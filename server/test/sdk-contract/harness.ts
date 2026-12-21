import { GoogleGenAI, type HttpOptions } from '@google/genai';
import { PROBE_BASE_URL } from './netGuard.js';

export const SENTINEL_KEY = 'SENTINEL-API-KEY-0000';

export interface CapturedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal | undefined;
}

export type StubHandler = (callNumber: number, req: CapturedRequest) => Response | Promise<Response>;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function okResponse(extra: Record<string, unknown> = {}): Response {
  return json({
    candidates: [
      { content: { role: 'model', parts: [{ text: 'hello' }] }, finishReason: 'STOP', index: 0 },
    ],
    usageMetadata: {
      promptTokenCount: 10,
      cachedContentTokenCount: 2,
      candidatesTokenCount: 5,
      thoughtsTokenCount: 3,
      totalTokenCount: 18,
    },
    ...extra,
  });
}

// A real SDK client whose only transport is the stub below.
export function makeProbeClient(handler: StubHandler, httpOptions: HttpOptions = {}) {
  const calls: CapturedRequest[] = [];
  const ai = new GoogleGenAI({
    apiKey: SENTINEL_KEY,
    httpOptions: {
      baseUrl: PROBE_BASE_URL,
      ...httpOptions,
      fetch: async (input, init) => {
        const raw = typeof init?.body === 'string' ? init.body : undefined;
        const req: CapturedRequest = {
          url: String(input),
          method: init?.method ?? 'GET',
          headers: Object.fromEntries(new Headers(init?.headers).entries()),
          body: raw ? JSON.parse(raw) : undefined,
          signal: init?.signal ?? undefined,
        };
        calls.push(req);
        return handler(calls.length, req);
      },
    },
  });
  return { ai, calls };
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
