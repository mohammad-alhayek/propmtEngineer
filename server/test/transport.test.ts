// Regression for the 2B-2G blind spot: every earlier SDK test injected `fetch`, which bypasses the
// SDK's production Node transport (its Undici dispatcher wrapper). These tests use NO injected
// fetch and talk to a throwaway server on 127.0.0.1 inside this process. Gemini is never contacted.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGeminiGateway } from '../src/gateway.js';
import { Orchestrator } from '../src/orchestrator.js';
import { KeyStore } from '../src/keyStore.js';
import { loadRegistry } from '../src/models.js';
import { silentLogger } from '../src/logger.js';
import { UsageStore } from '../src/usageStore.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const seen: { method: string; url: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> | null }[] = [];
let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null });
      res.setHeader('content-type', 'application/json');
      if (req.method === 'GET') return void res.end(JSON.stringify({ name: 'models/gemini-3.8-flash' }));
      setTimeout(() => {
        res.end(JSON.stringify({
          candidates: [{ content: { role: 'model', parts: [{ text: 'local answer' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 7, cachedContentTokenCount: 0, candidatesTokenCount: 3, thoughtsTokenCount: 2, totalTokenCount: 12 },
        }));
      }, raw.includes("SLOW-PROMPT") ? 4_000 : 100);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const gw = () => createGeminiGateway({ apiVersion: 'v1beta', deadlineMs: 5_000, baseUrl });

describe('production SDK transport (no injected fetch)', () => {
  it('completes a gemini-3.8-flash / low thinking / 1024 token generate request', async () => {
    seen.length = 0;
    const out = await gw().generate({
      apiKey: 'SENTINEL-TRANSPORT-KEY', model: 'gemini-3.8-flash', systemPrompt: 'sys', userPrompt: 'hi',
      temperature: null, topP: null, maxOutputTokens: 1024, thinkingLevel: 'low', signal: new AbortController().signal,
    });
    expect(out).toMatchObject({ text: 'local answer', finishReason: 'STOP' });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/v1beta/models/gemini-3.8-flash:generateContent' });
    expect(seen[0]?.headers['x-server-timeout']).toBe('7'); // ceil((5000 + 2000 backstop) / 1000)
    expect(seen[0]?.body?.['generationConfig']).toMatchObject({ maxOutputTokens: 1024, candidateCount: 1, thinkingConfig: { thinkingLevel: 'LOW' } });
    expect(JSON.stringify(seen[0]?.body)).not.toContain('SENTINEL-TRANSPORT-KEY');
  });

  it('the connection check also works on the same transport', async () => {
    seen.length = 0;
    await gw().checkKey({ apiKey: 'SENTINEL-TRANSPORT-KEY', model: 'gemini-3.8-flash', signal: new AbortController().signal });
    expect(seen).toMatchObject([{ method: 'GET', url: '/v1beta/models/gemini-3.8-flash', body: null }]);
  });

  it('the full orchestrated path (reserve → real SDK transport → settle) returns metrics, well inside the deadline', async () => {
    seen.length = 0;
    const dir = await mkdtemp(join(tmpdir(), 'pf-transport-'));
    try {
      const keys = new KeyStore();
      keys.set('SENTINEL-TRANSPORT-KEY');
      const usage = await UsageStore.open({ dir, logger: silentLogger });
      const orch = new Orchestrator({ registry: loadRegistry(), keys, usage, gateway: gw(), deadlineMs: 5_000 });
      const started = Date.now();
      const r = await orch.generate({
        requestId: 'transport-0001',
        input: { userPrompt: 'hi', systemPrompt: 'sys' },
        config: { model: 'gemini-3.8-flash', temperature: 1, topP: 0.95, maxOutputTokens: 1024, thinking: { mode: 'level', level: 'low' } },
      });
      expect(Date.now() - started).toBeLessThan(3_000);
      expect(r).toMatchObject({ outcome: 'completed', responseText: 'local answer', metrics: { promptTokens: 7, outputTokens: 3, thinkingTokens: 2, cachedTokens: 0, totalTokens: 12 } });
      expect(r.metrics.estimatedCostUsd).not.toBeNull();
      expect(seen).toHaveLength(1);
      expect(usage.summary(0, 0).today.generation).toMatchObject({ requests: 1, success: 1 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('a request that outlives the deadline is aborted on the real transport: one request, ambiguous, orphan clears, no retry', async () => {
    seen.length = 0;
    const dir = await mkdtemp(join(tmpdir(), 'pf-transport-'));
    try {
      const keys = new KeyStore();
      keys.set('SENTINEL-TRANSPORT-KEY');
      const usage = await UsageStore.open({ dir, logger: silentLogger });
      const orch = new Orchestrator({ registry: loadRegistry(), keys, usage, gateway: createGeminiGateway({ apiVersion: 'v1beta', deadlineMs: 300, baseUrl }), deadlineMs: 300 });
      const started = Date.now();
      await expect(
        orch.generate({ requestId: 'transport-slow1', input: { userPrompt: 'SLOW-PROMPT' }, config: { model: 'gemini-3.8-flash', temperature: 1, topP: 1, maxOutputTokens: 1024, thinking: { mode: 'level', level: 'low' } } }),
      ).rejects.toMatchObject({ code: 'PROVIDER_TIMEOUT' });
      expect(Date.now() - started).toBeLessThan(1_500);
      // The real transport honours the abort, so the orphan clears as soon as the SDK promise settles.
      for (let i = 0; i < 40 && orch.orphans > 0; i++) await new Promise((r) => setTimeout(r, 25));
      expect(orch.orphans).toBe(0);
      await new Promise((r) => setTimeout(r, 1_300)); // longer than the SDK's default 1 s retry delay
      expect(seen).toHaveLength(1);
      expect(usage.summary(0, 0).today.generation).toMatchObject({ requests: 1, ambiguous: 1 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
