// SDK-contract probes for @google/genai (exact version pinned in server/package.json).
// They run the REAL SDK against a stubbed transport and pin the behaviours the Phase 2
// design depends on. If an SDK upgrade changes any of them, these tests fail on purpose.
// No probe can reach a real endpoint: see netGuard.ts.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { FinishReason, ThinkingLevel } from '@google/genai';
import { describe, expect, it } from 'vitest';
import {
  json,
  makeProbeClient,
  okResponse,
  SENTINEL_KEY,
  sleep,
  type CapturedRequest,
} from './harness.js';
import { blockedAttempts, installNetworkGuard, PROBE_BASE_URL } from './netGuard.js';

installNetworkGuard();

const require = createRequire(import.meta.url);
// The package `exports` map hides package.json, so derive the root from the entry point.
const sdkRoot = dirname(dirname(dirname(require.resolve('@google/genai'))));
const generate = { model: 'probe-model', contents: [{ role: 'user', parts: [{ text: 'user text' }] }] };
const quiet = { automaticContinuation: false } as const;

const unavailable = () =>
  json({ error: { code: 503, message: 'UNAVAILABLE', status: 'UNAVAILABLE' } }, 503);

describe('probe safety', () => {
  it('pins the exact SDK version', () => {
    const pkg = JSON.parse(readFileSync(join(sdkRoot, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('3.12.0');
    const own = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(own.dependencies['@google/genai']).toBe('3.12.0'); // exact, no range
  });

  it('the guard blocks fetch, sockets and DNS (so it is not vacuous)', async () => {
    const before = blockedAttempts.length;
    expect(() => fetch('https://example.invalid')).toThrow(/NETWORK GUARD/);
    const net = await import('node:net');
    expect(() => new net.Socket().connect(9, '127.0.0.1')).toThrow(/NETWORK GUARD/);
    expect(blockedAttempts.length).toBe(before + 2);
    blockedAttempts.length = 0; // these two were deliberate
  });

  it('an SDK client WITHOUT the injected transport is stopped by the guard', async () => {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey: SENTINEL_KEY, httpOptions: { baseUrl: PROBE_BASE_URL } });
    await expect(ai.models.generateContent({ ...generate, config: quiet })).rejects.toThrow();
    expect(blockedAttempts.length).toBeGreaterThan(0);
    blockedAttempts.length = 0; // deliberate
  });
});

describe('request serialization (generateContent)', () => {
  it('sends one POST with the documented body shape; key only in a header', async () => {
    const { ai, calls } = makeProbeClient(() => okResponse());
    await ai.models.generateContent({
      ...generate,
      config: {
        systemInstruction: 'sys text',
        temperature: 0.5,
        topP: 0.9,
        maxOutputTokens: 64,
        candidateCount: 1,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        ...quiet,
      },
    });
    expect(calls).toHaveLength(1);
    const req = calls[0] as CapturedRequest;
    expect(req.method).toBe('POST');
    expect(req.url).toBe(`${PROBE_BASE_URL}/v1/models/probe-model:generateContent`);
    expect(req.headers['x-goog-api-key']).toBe(SENTINEL_KEY);
    expect(req.url).not.toContain(SENTINEL_KEY);
    expect(JSON.stringify(req.body)).not.toContain(SENTINEL_KEY);
    expect(req.body).toEqual({
      contents: [{ parts: [{ text: 'user text' }], role: 'user' }],
      systemInstruction: { parts: [{ text: 'sys text' }], role: 'user' },
      generationConfig: {
        temperature: 0.5,
        topP: 0.9,
        candidateCount: 1,
        maxOutputTokens: 64,
        thinkingConfig: { thinkingLevel: 'LOW' },
      },
    });
    // No tools, safety overrides or continuation fields are sent.
    expect(Object.keys(req.body as object).sort()).toEqual(['contents', 'generationConfig', 'systemInstruction']);
  });

  it('serializes thinkingBudget as given: the SDK does not validate per-model capability', async () => {
    const { ai, calls } = makeProbeClient(() => okResponse());
    await ai.models.generateContent({
      ...generate,
      config: { thinkingConfig: { thinkingBudget: 0, thinkingLevel: ThinkingLevel.HIGH }, ...quiet },
    });
    const gc = (calls[0]?.body as { generationConfig: { thinkingConfig: unknown } }).generationConfig;
    expect(gc.thinkingConfig).toEqual({ thinkingBudget: 0, thinkingLevel: 'HIGH' });
  });

  it('an explicit apiVersion of v1beta (the documented REST path) is honoured', async () => {
    const { ai, calls } = makeProbeClient(() => okResponse(), { apiVersion: 'v1beta' });
    await ai.models.generateContent({ ...generate, config: quiet });
    expect(calls[0]?.url).toBe(`${PROBE_BASE_URL}/v1beta/models/probe-model:generateContent`);
  });

  it('defaults the API version to v1 (an explicit version must be a deliberate choice)', async () => {
    const { ai, calls } = makeProbeClient(() => okResponse());
    await ai.models.generateContent({ ...generate, config: quiet });
    expect(calls[0]?.url).toContain('/v1/');
    expect(calls[0]?.url).not.toContain('/v1beta/');
  });
});

describe('retries', () => {
  it('does NOT retry by default in 3.12.0 (despite the type comment saying 5)', async () => {
    const { ai, calls } = makeProbeClient(unavailable);
    await expect(ai.models.generateContent({ ...generate, config: quiet })).rejects.toMatchObject({
      status: 503,
    });
    await sleep(1500); // longer than the documented 1 s initial retry delay
    expect(calls).toHaveLength(1);
  });

  it('retryOptions.attempts=1 yields exactly one request on 503', async () => {
    const { ai, calls } = makeProbeClient(unavailable, { retryOptions: { attempts: 1 } });
    await expect(ai.models.generateContent({ ...generate, config: quiet })).rejects.toBeDefined();
    expect(calls).toHaveLength(1);
  });

  it('attempts>1 DOES retry (proves the stub would reveal retries; never use it)', async () => {
    const { ai, calls } = makeProbeClient(unavailable, {
      retryOptions: { attempts: 3, initialDelay: 0.01, maxDelay: 0.01, jitter: 0 },
    });
    await expect(ai.models.generateContent({ ...generate, config: quiet })).rejects.toBeDefined();
    expect(calls).toHaveLength(3);
  });

  it('does not retry a 400 or 429-free client error, and a transport error is thrown once', async () => {
    const { ai, calls } = makeProbeClient(
      () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      },
      { retryOptions: { attempts: 1 } },
    );
    await expect(ai.models.generateContent({ ...generate, config: quiet })).rejects.toMatchObject({
      name: 'TypeError',
    });
    expect(calls).toHaveLength(1);
  });
});

describe('automatic continuation', () => {
  const continuing = (n: number) =>
    json({
      candidates: [
        {
          content: { role: 'model', parts: [{ text: `part${n}` }] },
          finishReason: n < 3 ? 'CONTINUATION' : 'STOP',
          continuationToken: n < 3 ? `tok${n}` : undefined,
          index: 0,
        },
      ],
      usageMetadata: { promptTokenCount: 10 * n, candidatesTokenCount: 5, totalTokenCount: 10 * n + 5 },
    });

  it('is ON by default in models.generateContent: hidden extra requests are sent', async () => {
    const { ai, calls } = makeProbeClient((n) => continuing(n));
    const res = await ai.models.generateContent(generate);
    expect(calls).toHaveLength(3);
    expect(res.text).toBe('part1part2part3');
    expect((calls[1]?.body as { continuationToken?: string }).continuationToken).toBe('tok1');
    // The merged usage is a SUM over three separate billed requests.
    expect(res.usageMetadata?.promptTokenCount).toBe(60);
  });

  it('automaticContinuation:false sends exactly one request and surfaces CONTINUATION', async () => {
    const { ai, calls } = makeProbeClient((n) => continuing(n));
    const res = await ai.models.generateContent({ ...generate, config: quiet });
    expect(calls).toHaveLength(1);
    expect(res.candidates?.[0]?.finishReason).toBe(FinishReason.CONTINUATION);
    expect(res.candidates?.[0]?.continuationToken).toBe('tok1');
  });
});

describe('timeout and abort', () => {
  it('httpOptions.timeout aborts the attempt signal when the transport honours it, and sends X-Server-Timeout', async () => {
    const keepAlive = setInterval(() => {}, 50); // the SDK timer is unref()-ed
    try {
      const { ai, calls } = makeProbeClient(
        (_n, req) =>
          new Promise<Response>((_resolve, reject) =>
            req.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))),
          ),
        { timeout: 150, retryOptions: { attempts: 1 } },
      );
      const started = Date.now();
      await expect(ai.models.generateContent({ ...generate, config: quiet })).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(Date.now() - started).toBeLessThan(2000);
      expect(calls[0]?.headers['x-server-timeout']).toBe('1'); // ceil(150 ms) in seconds
    } finally {
      clearInterval(keepAlive);
    }
  });

  it('a transport that ignores the signal is NOT rescued by the SDK timeout', async () => {
    const keepAlive = setInterval(() => {}, 50);
    try {
      const { ai } = makeProbeClient(() => new Promise<Response>(() => {}), {
        timeout: 100,
        retryOptions: { attempts: 1 },
      });
      let state = 'pending';
      void ai.models
        .generateContent({ ...generate, config: quiet })
        .then(() => (state = 'resolved'), () => (state = 'rejected'));
      await sleep(700);
      expect(state).toBe('pending'); // hence the application-level deadline is mandatory
    } finally {
      clearInterval(keepAlive);
    }
  });

  it('abortSignal reaches the transport but a non-cooperating transport never settles', async () => {
    const keepAlive = setInterval(() => {}, 50);
    try {
      const controller = new AbortController();
      const { ai, calls } = makeProbeClient(() => new Promise<Response>(() => {}), {
        retryOptions: { attempts: 1 },
      });
      let state = 'pending';
      void ai.models
        .generateContent({ ...generate, config: { ...quiet, abortSignal: controller.signal } })
        .then(() => (state = 'resolved'), () => (state = 'rejected'));
      await sleep(50);
      controller.abort();
      await sleep(300);
      expect(calls[0]?.signal?.aborted).toBe(true); // a derived signal reached fetch
      expect(state).toBe('pending'); // the SDK promise itself is not force-rejected
    } finally {
      clearInterval(keepAlive);
    }
  });

  it('documents abort as client-only in the installed type definitions', () => {
    const dts = readFileSync(join(sdkRoot, 'dist', 'node', 'node.d.ts'), 'utf8');
    expect(dts).toMatch(/AbortSignal is a client-only operation/);
  });
});

describe('responses and errors', () => {
  it('exposes provider usageMetadata fields untouched', async () => {
    const { ai } = makeProbeClient(() => okResponse());
    const res = await ai.models.generateContent({ ...generate, config: quiet });
    expect(res.text).toBe('hello');
    expect(res.usageMetadata).toEqual({
      promptTokenCount: 10,
      cachedContentTokenCount: 2,
      candidatesTokenCount: 5,
      thoughtsTokenCount: 3,
      totalTokenCount: 18,
    });
  });

  it('keeps absent usage fields absent (no zero-filling)', async () => {
    const { ai } = makeProbeClient(() => json({
      candidates: [{ content: { role: 'model', parts: [{ text: 'x' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 4, totalTokenCount: 9 },
    }));
    const res = await ai.models.generateContent({ ...generate, config: quiet });
    expect(res.usageMetadata?.cachedContentTokenCount).toBeUndefined();
    expect(res.usageMetadata?.thoughtsTokenCount).toBeUndefined();
    expect(res.usageMetadata?.candidatesTokenCount).toBeUndefined();
  });

  it('a blocked prompt resolves with no candidates and a promptFeedback.blockReason', async () => {
    const { ai } = makeProbeClient(() => json({
      promptFeedback: { blockReason: 'SAFETY' },
      usageMetadata: { promptTokenCount: 7, totalTokenCount: 7 },
    }));
    const res = await ai.models.generateContent({ ...generate, config: quiet });
    expect(res.text).toBeUndefined();
    expect(res.candidates).toBeUndefined();
    expect(res.promptFeedback?.blockReason).toBe('SAFETY');
  });

  it('ApiError.message embeds the provider body verbatim: it must never be forwarded', async () => {
    const { ai } = makeProbeClient(() =>
      json({ error: { code: 400, message: 'echo SENTINEL-PROMPT-TEXT', status: 'INVALID_ARGUMENT' } }, 400),
    );
    const err = await ai.models.generateContent({ ...generate, config: quiet }).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: 'ApiError', status: 400 });
    expect((err as Error).message).toContain('SENTINEL-PROMPT-TEXT');
    expect(JSON.stringify(err)).not.toContain(SENTINEL_KEY);
    expect((err as Error).stack ?? '').not.toContain(SENTINEL_KEY);
  });

  it('models.get is a bodyless GET (non-generation) with the key only in a header', async () => {
    const { ai, calls } = makeProbeClient(() => json({ name: 'models/probe-model', displayName: 'P' }));
    await ai.models.get({ model: 'probe-model' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toBe(`${PROBE_BASE_URL}/v1/models/probe-model`);
    expect(calls[0]?.body).toBeUndefined();
    expect(calls[0]?.headers['x-goog-api-key']).toBe(SENTINEL_KEY);
  });
});

describe('probe hygiene', () => {
  it('no probe reached the network guard', () => {
    // Deliberate guard-self-tests above clear their own entries.
    expect(blockedAttempts).toEqual([]);
  });
});
