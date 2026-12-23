import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GenerateResult } from '@promptforge/shared';
import { IdempotencyCache } from '../src/idempotency.js';
import { NotSentError, ProviderFailure } from '../src/gateway.js';
import { H, genBody, makeHarness, okRaw, SECRET_KEY, SECRET_PROMPT } from './helpers.js';
import type { Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await makeHarness({ deadlineMs: 80 });
  h.keys.set(SECRET_KEY);
});
afterEach(async () => h.cleanup());
const never = () => new Promise<never>(() => undefined);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('no external call without an explicit action', () => {
  it('every local route and an invalid/keyless generate make zero provider calls', async () => {
    h.keys.clear();
    for (const p of ['/api/health', '/api/key/status', '/api/models', '/api/usage']) await request(h.app).get(p);
    await request(h.app).post('/api/generate').set(H).send(genBody());
    await request(h.app).post('/api/generate').set(H).send({});
    await request(h.app).post('/api/key/test').set(H).send({});
    expect(h.gateway.generateCalls.length + h.gateway.checkCalls).toBe(0);
  });
});

describe('POST /api/generate', () => {
  it('returns a completed result with labelled, null-safe metrics', async () => {
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(res.status).toBe(200);
    const d = res.body.data as GenerateResult;
    expect(d).toMatchObject({ outcome: 'completed', finishReason: 'STOP', blockReason: null, replayed: false });
    expect(d.metrics).toMatchObject({ promptTokens: 100, cachedTokens: 20, outputTokens: 50, thinkingTokens: 10, totalTokens: 160, costIsEstimate: true });
    expect(d.metrics.estimatedCostUsd).toBeCloseTo((80 * 0.25 + 20 * 0.025 + 60 * 1.5) / 1e6, 12);
    expect(h.gateway.generateCalls[0]).toMatchObject({ systemPrompt: 'be brief', userPrompt: SECRET_PROMPT, temperature: 0.5, topP: 0.9, maxOutputTokens: 256, thinkingLevel: null });
  });

  it('a blocked prompt is ok:true but clearly "blocked" with empty text, and is counted', async () => {
    h.gateway.generateImpl = async () => ({ text: '', finishReason: null, blockReason: 'SAFETY', usage: { promptTokenCount: 4 } });
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(res.body.data).toMatchObject({ outcome: 'blocked', responseText: '', blockReason: 'SAFETY' });
    expect(h.usage.summary(0, 0).today.generation).toMatchObject({ requests: 1, blocked: 1, success: 0 });
  });

  it.each([
    ['MAX_TOKENS', 'partial', 'truncated'],
    ['CONTINUATION', 'partial', 'incomplete'],
    ['SAFETY', '', 'blocked'],
    ['SAFETY', 'part', 'incomplete'],
    ['STOP', '', 'incomplete'],
  ])('finishReason %s with text %j → %s', async (finishReason, text, outcome) => {
    h.gateway.generateImpl = async () => okRaw({ finishReason, text });
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(res.body.data.outcome).toBe(outcome);
  });

  it('omits sampling params for models that ignore them and forwards verified thinking levels', async () => {
    const cfg = { model: 'gemini-3.8-flash', temperature: 1, topP: 0.5, maxOutputTokens: 100, thinking: { mode: 'level', level: 'high' } };
    const res = await request(h.app).post('/api/generate').set(H).send(genBody({ config: cfg }));
    expect(h.gateway.generateCalls[0]).toMatchObject({ temperature: null, topP: null, thinkingLevel: 'high' });
    expect(res.body.data.appliedConfig).toMatchObject({ temperature: null, topP: null, thinking: { mode: 'level', level: 'high' } });
  });

  it('rejects thinking that the model cannot take, before any reservation', async () => {
    const cfg = { model: 'gemini-3.6-flash', temperature: 1, topP: 0.5, maxOutputTokens: 100, thinking: { mode: 'level', level: 'low' } };
    const res = await request(h.app).post('/api/generate').set(H).send(genBody({ config: cfg }));
    expect(res.status).toBe(400);
    expect(h.usage.summary(0, 0).today.generation.requests).toBe(0);
  });

  it('NO_KEY when no key is set', async () => {
    h.keys.clear();
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(res.body.error.code).toBe('NO_KEY');
  });

  it('never logs prompts, responses, or keys', async () => {
    await request(h.app).post('/api/generate').set(H).send(genBody());
    h.gateway.generateImpl = async () => { throw new ProviderFailure(500, 'The provider is temporarily unavailable.'); };
    await request(h.app).post('/api/generate').set(H).send(genBody({}, 'req-00000002'));
    const logs = h.lines.join('\n');
    expect(logs).toContain('POST generate 200');
    for (const s of [SECRET_KEY, SECRET_PROMPT, 'SENTINEL-RESPONSE-TEXT', 'be brief']) expect(logs).not.toContain(s);
  });
});

describe('provider errors', () => {
  it('are sanitized, counted, never retried, and release the lock', async () => {
    h.gateway.generateImpl = async () => { throw new ProviderFailure(503, 'The provider is temporarily unavailable.'); };
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual({ code: 'PROVIDER_ERROR', message: 'The provider is temporarily unavailable.', reason: 'unavailable' });
    expect(h.gateway.generateCalls).toHaveLength(1);
    expect(h.usage.summary(0, 0).today.generation).toMatchObject({ requests: 1, failure: 1 });
    expect(h.orchestrator.inFlight).toBe(0);
    h.gateway.generateImpl = async () => okRaw();
    expect((await request(h.app).post('/api/generate').set(H).send(genBody({}, 'req-00000002'))).status).toBe(200);
  });

  it('an unknown error is ambiguous, and its text never reaches the client', async () => {
    h.gateway.generateImpl = async () => { throw new Error(`leak ${SECRET_KEY} ${SECRET_PROMPT}`); };
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(JSON.stringify(res.body)).not.toMatch(/SENTINEL/);
    expect(h.usage.summary(0, 0).today.generation).toMatchObject({ requests: 1, ambiguous: 1 });
  });

  it('refund happens only for a request confirmed not sent', async () => {
    h.gateway.generateImpl = async () => { throw new NotSentError('x'); };
    await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(h.usage.summary(0, 0).today.generation.requests).toBe(0);
    h.gateway.generateImpl = async () => { throw new ProviderFailure(null, 'transport'); };
    await request(h.app).post('/api/generate').set(H).send(genBody({}, 'req-00000002'));
    expect(h.usage.summary(0, 0).today.generation).toMatchObject({ requests: 1, ambiguous: 1 });
  });

  it('a synchronous gateway throw still settles the reservation and frees the entry', async () => {
    h.gateway.generateImpl = () => { throw new Error('sync'); };
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(res.status).toBe(502);
    expect(h.usage.pendingCount).toBe(0);
    expect(h.orchestrator.inFlight).toBe(0);
  });
});

describe('deadline, orphans and ambiguity', () => {
  it('an unanswered call times out as ambiguous, aborts the signal, and tracks an orphan', async () => {
    let signal: AbortSignal | undefined;
    h.gateway.generateImpl = (p) => { signal = p.signal; return never(); };
    const res = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(res.status).toBe(504);
    expect(res.body.error.code).toBe('PROVIDER_TIMEOUT');
    expect(res.body.error.message).toMatch(/may still be processed/);
    expect(signal?.aborted).toBe(true);
    expect(h.usage.summary(0, 0).today.generation).toMatchObject({ requests: 1, ambiguous: 1 });
    expect(h.orchestrator.orphans).toBe(1); // still unconfirmed: the local timer proves nothing remotely
    expect(h.orchestrator.inFlight).toBe(0);
    expect(h.usage.pendingCount).toBe(0);
  });

  it('an orphan is cleared only when its promise actually settles, and a late result changes no counters', async () => {
    let finish!: (r: ReturnType<typeof okRaw>) => void;
    h.gateway.generateImpl = () => new Promise((r) => { finish = r; });
    await request(h.app).post('/api/generate').set(H).send(genBody());
    const before = JSON.stringify(h.usage.summary(0, 0).today);
    expect(h.orchestrator.orphans).toBe(1);
    finish(okRaw());
    await sleep(10);
    expect(h.orchestrator.orphans).toBe(0);
    expect(JSON.stringify(h.usage.summary(0, 0).today)).toBe(before);
  });

  it('with the orphan cap reached, new external calls get BUSY and make no call', async () => {
    h.gateway.generateImpl = never;
    for (let i = 0; i < 2; i++) await request(h.app).post('/api/generate').set(H).send(genBody({}, `req-orph-${i}000`));
    expect(h.orchestrator.orphans).toBe(2);
    const res = await request(h.app).post('/api/generate').set(H).send(genBody({}, 'req-00000009'));
    expect(res.body.error.code).toBe('BUSY');
    expect((await request(h.app).post('/api/key/test').set(H).send({})).body.error.code).toBe('BUSY');
    expect(h.gateway.generateCalls).toHaveLength(2);
    expect(h.orchestrator.usageSummary().orphans).toBe(2);
  });

  it('a second request while one is running is BUSY and does not reserve', async () => {
    let finish!: () => void;
    h.gateway.generateImpl = () => new Promise((r) => { finish = () => r(okRaw()); });
    const first = h.orchestrator.generate(genBody());
    await sleep(5);
    await expect(h.orchestrator.generate(genBody({}, 'req-00000002'))).rejects.toMatchObject({ code: 'BUSY' });
    expect(h.usage.summary(1, 0).inFlight).toBe(1);
    finish();
    await first;
    expect(h.usage.summary(0, 0).today.generation.requests).toBe(1);
  });
});

describe('idempotency', () => {
  it('a repeated requestId returns the original result with one provider call', async () => {
    const a = await request(h.app).post('/api/generate').set(H).send(genBody());
    const b = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(h.gateway.generateCalls).toHaveLength(1);
    expect(a.body.data.replayed).toBe(false);
    expect(b.body.data).toEqual({ ...a.body.data, replayed: true });
    expect(h.usage.summary(0, 0).today.generation.requests).toBe(1);
  });

  it('concurrent duplicates make one provider call', async () => {
    h.gateway.generateImpl = async () => { await sleep(20); return okRaw(); };
    const rs = await Promise.allSettled([h.orchestrator.generate(genBody()), h.orchestrator.generate(genBody()), h.orchestrator.generate(genBody())]);
    expect(rs.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(h.gateway.generateCalls).toHaveLength(1);
  });

  it('same requestId with different content is a conflict', async () => {
    await request(h.app).post('/api/generate').set(H).send(genBody());
    const res = await request(h.app).post('/api/generate').set(H).send(genBody({ input: { userPrompt: 'different' } }));
    expect(res.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(h.gateway.generateCalls).toHaveLength(1);
  });

  it('a stored failure is replayed instead of spending budget again', async () => {
    h.gateway.generateImpl = async () => { throw new ProviderFailure(500, 'The provider is temporarily unavailable.'); };
    await request(h.app).post('/api/generate').set(H).send(genBody());
    const again = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(again.body.error.code).toBe('PROVIDER_ERROR');
    expect(h.gateway.generateCalls).toHaveLength(1);
  });

  it('rejections before reservation are not stored: the same id may be retried', async () => {
    h.keys.clear();
    await request(h.app).post('/api/generate').set(H).send(genBody());
    h.keys.set(SECRET_KEY);
    expect((await request(h.app).post('/api/generate').set(H).send(genBody())).status).toBe(200);
    await h.usage.updateSettings({ generationBudget: 1 });
    expect((await request(h.app).post('/api/generate').set(H).send(genBody({}, 'req-00000002'))).body.error.code).toBe('BUDGET_EXCEEDED');
    await h.usage.updateSettings({ generationBudget: 5 });
    expect((await request(h.app).post('/api/generate').set(H).send(genBody({}, 'req-00000002'))).status).toBe(200);
  });

  it('is scoped by API-key generation', async () => {
    await request(h.app).post('/api/generate').set(H).send(genBody());
    h.keys.set(SECRET_KEY + '2');
    const r = await request(h.app).post('/api/generate').set(H).send(genBody());
    expect(r.body.data.replayed).toBe(false);
    expect(h.gateway.generateCalls).toHaveLength(2);
  });

  describe('limits', () => {
    const outcome = (n: number) => ({ ok: true as const, data: { pad: 'x'.repeat(n) } });
    it('caps entries (50), evicting the oldest completed first', () => {
      let t = 0;
      const c = new IdempotencyCache<unknown>({ maxEntries: 50, ttlMs: 1e9, maxBytes: 1e9 }, () => ++t);
      for (let i = 0; i < 60; i++) { c.begin(`s${i}`, 'f'); c.complete(`s${i}`, outcome(1) as never); }
      expect(c.size).toBe(50);
      expect(c.begin('s0', 'f').kind).toBe('new'); // evicted
      expect(c.begin('s59', 'f').kind).toBe('replay');
    });
    it('expires completed entries after the TTL (10 min)', () => {
      let t = 0;
      const c = new IdempotencyCache<unknown>(undefined, () => t);
      c.begin('a', 'f'); c.complete('a', outcome(1) as never);
      t = 10 * 60_000 - 1;
      expect(c.begin('a', 'f').kind).toBe('replay');
      t = 20 * 60_000;
      expect(c.begin('a', 'f').kind).toBe('new');
    });
    it('caps total bytes (4 MB) and never evicts an in-flight entry', () => {
      const c = new IdempotencyCache<unknown>(undefined, () => 0);
      c.begin('live', 'f');
      for (let i = 0; i < 6; i++) { c.begin(`b${i}`, 'f'); c.complete(`b${i}`, outcome(1_000_000) as never); }
      expect(c.bytes).toBeLessThanOrEqual(4 * 1024 * 1024);
      expect(c.begin('live', 'f').kind).toBe('inflight');
    });
    it('an oversize single result is retained only as a tombstone', () => {
      const c = new IdempotencyCache<unknown>(undefined, () => 0);
      c.begin('big', 'f'); c.complete('big', outcome(5 * 1024 * 1024) as never);
      const b = c.begin('big', 'f');
      expect(b.kind === 'replay' && b.outcome.ok === false).toBe(true);
    });
  });
});

describe('key test (non-generation path)', () => {
  it('uses the non-generation budget and the metadata lookup, never generateContent', async () => {
    const res = await request(h.app).post('/api/key/test').set(H).send({});
    expect(res.body).toEqual({ ok: true, data: { reachable: true, model: 'gemini-3.8-flash' } });
    expect(h.gateway.checkCalls).toBe(1);
    expect(h.gateway.generateCalls).toHaveLength(0);
    const t = h.usage.summary(0, 0).today;
    expect(t.nonGeneration.requests).toBe(1);
    expect(t.generation.requests).toBe(0);
  });
  it('maps rejection to a sanitized error and a timeout to ambiguity', async () => {
    h.gateway.checkImpl = async () => { throw new ProviderFailure(403, 'The provider rejected the API key or the request is not permitted.'); };
    const bad = await request(h.app).post('/api/key/test').set(H).send({ model: 'gemini-3.6-flash' });
    expect(bad.body.error.code).toBe('PROVIDER_ERROR');
    h.gateway.checkImpl = never;
    const slow = await request(h.app).post('/api/key/test').set(H).send({});
    expect(slow.body.error.code).toBe('PROVIDER_TIMEOUT');
    expect(h.usage.summary(0, 0).today.nonGeneration).toMatchObject({ requests: 2, failure: 1, ambiguous: 1 });
  });
});
