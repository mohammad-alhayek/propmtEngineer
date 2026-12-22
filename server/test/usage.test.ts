import { readFile, writeFile, access, readdir } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AppError } from '../src/errors.js';
import { H, makeHarness, genBody, SECRET_KEY, SECRET_PROMPT } from './helpers.js';
import type { Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => (h = await makeHarness()));
afterEach(async () => h.cleanup());
const exists = (p: string) => access(p).then(() => true, () => false);

describe('reservation and budgets', () => {
  it('persists the reservation before the provider call and survives restart', async () => {
    await h.keys.set(SECRET_KEY);
    let fileDuringCall = '';
    h.gateway.generateImpl = async () => {
      fileDuringCall = await readFile(`${h.dir}/usage.json`, 'utf8');
      return { text: 'x', finishReason: 'STOP', blockReason: null, usage: undefined };
    };
    await h.orchestrator.generate(genBody());
    const during = JSON.parse(fileDuringCall);
    expect(Object.keys(during.pending)).toHaveLength(1);
    const day = Object.values(during.days)[0] as { generation: { requests: number } };
    expect(day.generation.requests).toBe(1);

    const reopened = await h.reopen();
    expect(reopened.summary(0, 0).today.generation.requests).toBe(1);
    expect(reopened.settings).toEqual({ generationBudget: 30, nonGenerationBudget: 5, defaultMaxOutputTokens: 1024 });
  });

  it('unresolved reservations from a crash are counted as used after restart', async () => {
    const id = await h.usage.reserve('generation', 'generate');
    expect(id).toBeTruthy();
    const reopened = await h.reopen(); // process "crashed" with the reservation pending
    const t = reopened.summary(0, 0).today.generation;
    expect(t).toMatchObject({ requests: 1, unresolved: 1 });
  });

  it('budget 30: sequential requests beyond 30 are rejected with no provider call', async () => {
    h.keys.set(SECRET_KEY);
    let ok = 0, rejected = 0;
    for (let i = 0; i < 35; i++) {
      try { await h.orchestrator.generate(genBody({}, `req-seq-${String(i).padStart(4, '0')}`)); ok++; }
      catch (e) { expect((e as AppError).code).toBe('BUDGET_EXCEEDED'); rejected++; }
    }
    expect([ok, rejected, h.gateway.generateCalls.length]).toEqual([30, 5, 30]);
  });

  it('budget 30 under concurrent load: never more than 30 provider calls admitted', async () => {
    h.keys.set(SECRET_KEY);
    await h.usage.updateSettings({ generationBudget: 30 });
    h.gateway.generateImpl = async () => { await new Promise((r) => setTimeout(r, 1)); return { text: 'x', finishReason: 'STOP', blockReason: null, usage: undefined }; };
    let okTotal = 0;
    for (let wave = 0; wave < 6; wave++) {
      const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => h.orchestrator.generate(genBody({}, `req-c${wave}-${String(i).padStart(4, '0')}`))));
      okTotal += results.filter((r) => r.status === 'fulfilled').length;
      for (const r of results) if (r.status === 'rejected') expect(['BUSY', 'BUDGET_EXCEEDED']).toContain((r.reason as AppError).code);
    }
    expect(h.gateway.generateCalls.length).toBe(okTotal);
    expect(h.gateway.generateCalls.length).toBeLessThanOrEqual(30);
    expect(h.usage.summary(0, 0).today.generation.requests).toBe(h.gateway.generateCalls.length);
  });

  it('generation and non-generation budgets are separate', async () => {
    h.keys.set(SECRET_KEY);
    await h.usage.updateSettings({ generationBudget: 0 });
    await expect(h.orchestrator.generate(genBody())).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
    await expect(h.orchestrator.keyTest(undefined)).resolves.toMatchObject({ reachable: true });
    expect(h.usage.summary(0, 0).today.nonGeneration.requests).toBe(1);
  });

  it('day rollover starts a new day record', async () => {
    let now = new Date(2026, 11, 21, 12);
    const h2 = await makeHarness({ now: () => now });
    h2.keys.set(SECRET_KEY);
    await h2.orchestrator.generate(genBody());
    now = new Date(2026, 11, 22, 12);
    expect(h2.usage.summary(0, 0).today.generation.requests).toBe(0);
    expect(h2.usage.summary(0, 0).history).toHaveLength(1);
    await h2.cleanup();
  });
});

describe('summary content', () => {
  it('has per-operation counts, tokens, estimated cost, missing-metric counts, and no prompt/response text', async () => {
    h.keys.set(SECRET_KEY);
    await h.orchestrator.generate(genBody());
    h.gateway.generateImpl = async () => ({ text: 'y', finishReason: 'STOP', blockReason: null, usage: { promptTokenCount: 5 } });
    await h.orchestrator.generate(genBody({}, 'req-00000002'));
    const t = h.usage.summary(0, 0).today;
    expect(t.byOperation.generate).toMatchObject({ requests: 2, success: 2 });
    expect(t.tokens.prompt).toBe(105);
    expect(t.estimatedCostUsd).toBeGreaterThan(0);
    expect(t.missingMetrics).toMatchObject({ prompt: 0, output: 1, cost: 1 });
    const raw = JSON.stringify(h.usage.summary(0, 0)) + (await readFile(`${h.dir}/usage.json`, 'utf8'));
    expect(raw).not.toContain('SENTINEL');
    expect(raw).not.toContain(SECRET_PROMPT);
  });
});

describe('corrupt file → blocked until explicit reset', () => {
  it('backs up, blocks AI, survives restart, and only reset clears it', async () => {
    h.keys.set(SECRET_KEY);
    await h.orchestrator.generate(genBody());
    await writeFile(`${h.dir}/usage.json`, '{not json', 'utf8');

    const blocked = await h.reopen();
    expect(blocked.state).toBe('blocked');
    expect((await readdir(h.dir)).some((f) => f.startsWith('usage.json.corrupt-'))).toBe(true);
    expect(await exists(`${h.dir}/usage.blocked`)).toBe(true);
    await expect(blocked.reserve('generation', 'generate')).rejects.toMatchObject({ code: 'USAGE_FILE_CORRUPT' });

    // Even if someone repairs the file by hand, the marker keeps AI blocked after another restart.
    await writeFile(`${h.dir}/usage.json`, JSON.stringify({ version: 1, settings: { generationBudget: 1, nonGenerationBudget: 1, defaultMaxOutputTokens: 1 }, pending: {}, days: {} }));
    const again = await h.reopen();
    expect(again.state).toBe('blocked');

    await again.reset();
    expect(again.state).toBe('ok');
    expect(await exists(`${h.dir}/usage.blocked`)).toBe(false);
    expect((await h.reopen()).state).toBe('ok');
    await expect(again.reserve('generation', 'generate')).resolves.toBeTruthy();
  });

  it('structurally invalid but parseable JSON is also corrupt', async () => {
    await writeFile(`${h.dir}/usage.json`, JSON.stringify({ version: 1, settings: { generationBudget: -4 }, pending: {}, days: {} }));
    expect((await h.reopen()).state).toBe('blocked');
  });

  it('HTTP: blocked state is reported, generation refused, reset needs {confirm:true}', async () => {
    await writeFile(`${h.dir}/usage.json`, 'garbage');
    const store = await h.reopen();
    const { Orchestrator } = await import('../src/orchestrator.js');
    const { createApp } = await import('../src/app.js');
    const orchestrator = new Orchestrator({ registry: h.registry, keys: h.keys, usage: store, gateway: h.gateway, deadlineMs: 1000 });
    const app = createApp({ registry: h.registry, keys: h.keys, usage: store, orchestrator, projects: h.projects, logger: h.logger });
    h.keys.set(SECRET_KEY);
    expect((await request(app).get('/api/usage')).body.data.state).toBe('blocked');
    const gen = await request(app).post('/api/generate').set(H).send(genBody());
    expect(gen.status).toBe(423);
    expect(gen.body.error.code).toBe('USAGE_FILE_CORRUPT');
    expect(h.gateway.generateCalls).toHaveLength(0);
    expect((await request(app).post('/api/usage/reset').set(H).send({})).status).toBe(400);
    expect((await request(app).post('/api/usage/reset').set(H).send({ confirm: true })).body.data.state).toBe('ok');
  });
});

describe('degraded state (fail closed)', () => {
  it('a failed persist blocks new provider calls; reset is the only recovery; ok-state reset is refused', async () => {
    h.keys.set(SECRET_KEY);
    await expect(h.usage.reset()).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    // Make persistence fail: a directory where the temp file must go.
    const { mkdir, rm } = await import('node:fs/promises');
    await mkdir(`${h.dir}/usage.json.tmp`);
    await expect(h.orchestrator.generate(genBody())).rejects.toMatchObject({ code: 'USAGE_UNRELIABLE' });
    expect(h.gateway.generateCalls).toHaveLength(0); // nothing sent, nothing spent
    expect(h.usage.state).toBe('degraded');
    expect(h.usage.summary(0, 0).today.generation.requests).toBe(0);
    await expect(h.orchestrator.generate(genBody({}, 'req-00000002'))).rejects.toMatchObject({ code: 'USAGE_UNRELIABLE' });
    await expect(h.orchestrator.keyTest(undefined)).rejects.toMatchObject({ code: 'USAGE_UNRELIABLE' });
    await rm(`${h.dir}/usage.json.tmp`, { recursive: true });
    // Healing the disk alone does not re-enable provider calls.
    await expect(h.orchestrator.generate(genBody({}, 'req-00000003'))).rejects.toMatchObject({ code: 'USAGE_UNRELIABLE' });
    await h.usage.reset();
    expect(h.usage.state).toBe('ok');
    await expect(h.orchestrator.generate(genBody({}, 'req-00000004'))).resolves.toMatchObject({ outcome: 'completed' });
  });

  it('a settle persist failure degrades the store but still returns the result already obtained', async () => {
    h.keys.set(SECRET_KEY);
    const { mkdir, rm } = await import('node:fs/promises');
    h.gateway.generateImpl = async () => {
      await mkdir(`${h.dir}/usage.json.tmp`); // break the NEXT write (the settle)
      return { text: 'ok', finishReason: 'STOP', blockReason: null, usage: undefined };
    };
    await expect(h.orchestrator.generate(genBody())).resolves.toMatchObject({ responseText: 'ok' });
    expect(h.usage.state).toBe('degraded');
    await rm(`${h.dir}/usage.json.tmp`, { recursive: true });
    await expect(h.orchestrator.generate(genBody({}, 'req-00000002'))).rejects.toMatchObject({ code: 'USAGE_UNRELIABLE' });
    expect(h.gateway.generateCalls).toHaveLength(1);
  });

  it('reset is refused while a reservation is in flight', async () => {
    h.keys.set(SECRET_KEY);
    await writeFile(`${h.dir}/usage.json`, 'garbage');
    const id = await h.usage.reserve('generation', 'generate');
    await writeFile(`${h.dir}/usage.json`, 'garbage');
    // force degraded via a failing persist on the next reserve
    const { mkdir } = await import('node:fs/promises');
    await mkdir(`${h.dir}/usage.json.tmp`);
    await expect(h.usage.reserve('generation', 'generate')).rejects.toMatchObject({ code: 'USAGE_UNRELIABLE' });
    await expect(h.usage.reset()).rejects.toMatchObject({ code: 'BUSY' });
    expect(id).toBeTruthy();
  });
});

describe('settings reconciliation', () => {
  const file = (settings: object) => JSON.stringify({ version: 1, settings, pending: {}, days: { '2026-12-20': { date: '2026-12-20', generation: { requests: 3, success: 3, failure: 0, blocked: 0, ambiguous: 0, unresolved: 0 }, nonGeneration: { requests: 1, success: 1, failure: 0, blocked: 0, ambiguous: 0, unresolved: 0 }, tokens: { prompt: 9, output: 8, thinking: 0, cached: 0, total: 17 }, estimatedCostUsd: 0.5, missingMetrics: { prompt: 0, output: 0, thinking: 0, cached: 0, total: 0, cost: 0 }, byOperation: {} } } });
  it('moves an untouched old-default file to the new defaults and keeps history', async () => {
    await writeFile(`${h.dir}/usage.json`, file({ generationBudget: 30, nonGenerationBudget: 20, defaultMaxOutputTokens: 2048 }));
    const s = await h.reopen();
    expect(s.settings).toEqual({ generationBudget: 30, nonGenerationBudget: 5, defaultMaxOutputTokens: 1024 });
    expect(s.summary(0, 0).history[0]).toMatchObject({ date: '2026-12-20', generation: { requests: 3 }, estimatedCostUsd: 0.5 });
    expect(JSON.parse(await readFile(`${h.dir}/usage.json`, 'utf8')).settings.nonGenerationBudget).toBe(5);
  });
  it('keeps intentionally edited settings untouched', async () => {
    await writeFile(`${h.dir}/usage.json`, file({ generationBudget: 30, nonGenerationBudget: 20, defaultMaxOutputTokens: 4096 }));
    expect((await h.reopen()).settings).toEqual({ generationBudget: 30, nonGenerationBudget: 20, defaultMaxOutputTokens: 4096 });
  });
});

describe('settings', () => {
  it('validated and persisted', async () => {
    const bad = await request(h.app).put('/api/usage/settings').set(H).send({ generationBudget: -1 });
    expect(bad.status).toBe(400);
    const good = await request(h.app).put('/api/usage/settings').set(H).send({ generationBudget: 5 });
    expect(good.body.data.settings.generationBudget).toBe(5);
    expect((await h.reopen()).settings.generationBudget).toBe(5);
  });
});
