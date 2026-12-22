// The production gateway against the real SDK, with a stub transport. The network guard makes
// any request that escapes the stub fail the run, so nothing here can reach Gemini.
import { describe, expect, it } from 'vitest';
import { ApiError } from '@google/genai';
import { createGeminiGateway, ProviderFailure, sanitizeProviderError } from '../src/gateway.js';
import type { GenerateParams } from '../src/gateway.js';
import { blockedAttempts, installNetworkGuard, PROBE_BASE_URL } from './sdk-contract/netGuard.js';
import { json, okResponse } from './sdk-contract/harness.js';

installNetworkGuard();

const KEY = 'SENTINEL-GATEWAY-KEY-0001';
interface Seen { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | undefined }

function setup(handler: (n: number) => Response) {
  const seen: Seen[] = [];
  const gw = createGeminiGateway({
    apiVersion: 'v1beta',
    deadlineMs: 5_000,
    baseUrl: PROBE_BASE_URL,
    fetch: async (input, init) => {
      seen.push({
        url: String(input),
        method: init?.method ?? 'GET',
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined,
      });
      return handler(seen.length);
    },
  });
  return { gw, seen };
}
const params = (over: Partial<GenerateParams> = {}): GenerateParams => ({
  apiKey: KEY, model: 'gemini-3.1-flash-lite', userPrompt: 'hello', systemPrompt: 'sys',
  temperature: 0.4, topP: 0.8, maxOutputTokens: 77, thinkingLevel: null, signal: new AbortController().signal, ...over,
});

describe('gateway guards (pinned by the 2A probes)', () => {
  it('sends one v1beta request with the key only in a header and the documented body shape', async () => {
    const { gw, seen } = setup(() => okResponse());
    const out = await gw.generate(params());
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe(`${PROBE_BASE_URL}/v1beta/models/gemini-3.1-flash-lite:generateContent`);
    expect(seen[0]?.headers['x-goog-api-key']).toBe(KEY);
    expect(JSON.stringify(seen[0])).not.toContain(KEY.concat('x'));
    expect(seen[0]?.url).not.toContain(KEY);
    expect(JSON.stringify(seen[0]?.body)).not.toContain(KEY);
    const gc = (seen[0]?.body?.['generationConfig'] ?? {}) as Record<string, unknown>;
    expect(gc).toMatchObject({ temperature: 0.4, topP: 0.8, maxOutputTokens: 77, candidateCount: 1 });
    expect(seen[0]?.body?.['systemInstruction']).toBeDefined();
    expect(seen[0]?.body).not.toHaveProperty('continuationToken');
    expect(out).toMatchObject({ text: 'hello', finishReason: 'STOP', blockReason: null });
    expect(out.usage).toMatchObject({ promptTokenCount: 10, cachedContentTokenCount: 2, candidatesTokenCount: 5, thoughtsTokenCount: 3 });
  });

  it('never retries: a 503 is exactly one request, even after the SDK retry delay would have elapsed', async () => {
    const { gw, seen } = setup(() => json({ error: { message: 'RAW PROVIDER BODY with secret' } }, 503));
    await expect(gw.generate(params())).rejects.toMatchObject({ status: 503, message: 'The provider is temporarily unavailable.' });
    await new Promise((r) => setTimeout(r, 1_600));
    expect(seen).toHaveLength(1);
  });

  it('never continues automatically: a CONTINUATION response is one request and is surfaced as-is', async () => {
    const { gw, seen } = setup(() =>
      json({ candidates: [{ content: { role: 'model', parts: [{ text: 'part' }] }, finishReason: 'CONTINUATION' }], continuationToken: 'tok', usageMetadata: { promptTokenCount: 1 } }),
    );
    const out = await gw.generate(params());
    expect(seen).toHaveLength(1);
    expect(out).toMatchObject({ text: 'part', finishReason: 'CONTINUATION' });
  });

  it('sends the thinking level only when asked, and excludes thought parts from the text', async () => {
    const { gw, seen } = setup(() =>
      json({ candidates: [{ content: { role: 'model', parts: [{ text: 'secret thoughts', thought: true }, { text: 'answer' }] }, finishReason: 'STOP' }] }),
    );
    const out = await gw.generate(params({ thinkingLevel: 'high', temperature: null, topP: null }));
    expect(out.text).toBe('answer');
    const gc = (seen[0]?.body?.['generationConfig'] ?? {}) as Record<string, unknown>;
    expect(gc['thinkingConfig']).toEqual({ thinkingLevel: 'HIGH' });
    expect(gc).not.toHaveProperty('temperature');
    expect(gc).not.toHaveProperty('topP');
    const plain = setup(() => okResponse());
    await plain.gw.generate(params());
    expect(JSON.stringify(plain.seen[0]?.body)).not.toContain('thinkingConfig');
  });

  it('requests JSON output (documented responseMimeType) only when asked', async () => {
    const { gw, seen } = setup(() => okResponse());
    await gw.generate(params({ jsonOutput: true }));
    await gw.generate(params());
    expect((seen[0]?.body?.['generationConfig'] as Record<string, unknown>)['responseMimeType']).toBe('application/json');
    expect(seen[1]?.body?.['generationConfig'] as Record<string, unknown>).not.toHaveProperty('responseMimeType');
  });

  it('a blocked prompt resolves with a blockReason and no text; usage is passed through untouched', async () => {
    const { gw } = setup(() => json({ promptFeedback: { blockReason: 'SAFETY' }, usageMetadata: { promptTokenCount: 3 } }));
    const out = await gw.generate(params());
    expect(out).toEqual({ text: '', finishReason: null, blockReason: 'SAFETY', usage: { promptTokenCount: 3 } });
    expect(out.usage).not.toHaveProperty('thoughtsTokenCount');
  });

  it('the connection check is a bodyless metadata GET, not generateContent', async () => {
    const { gw, seen } = setup(() => json({ name: 'models/gemini-3.1-flash-lite' }));
    await gw.checkKey({ apiKey: KEY, model: 'gemini-3.1-flash-lite', signal: new AbortController().signal });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: 'GET', url: `${PROBE_BASE_URL}/v1beta/models/gemini-3.1-flash-lite` });
    expect(seen[0]?.body).toBeUndefined();
  });

  it('provider errors are reduced to fixed text and never include the raw body', () => {
    const e = new ApiError({ message: `{"error":{"message":"leaky ${KEY}"}}`, status: 403 });
    const f = sanitizeProviderError(e);
    expect(f).toBeInstanceOf(ProviderFailure);
    expect(f.message).not.toContain(KEY);
    expect(f.status).toBe(403);
    expect(sanitizeProviderError(new TypeError(`fetch failed ${KEY}`)).status).toBeNull();
  });

  it('no request escaped the stub transport', () => {
    expect(blockedAttempts).toEqual([]);
  });
});
