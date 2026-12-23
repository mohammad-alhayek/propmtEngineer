import { ApiError, GoogleGenAI, ThinkingLevel as SdkThinkingLevel } from '@google/genai';
import type { HttpOptions } from '@google/genai';
import type { ProviderReason, ThinkingLevel } from '@promptforge/shared';
import type { RawUsage } from './cost.js';

// Gemini is the only provider; this interface exists so tests can substitute the transport,
// not to support other providers.
export interface GenerateParams {
  apiKey: string;
  model: string;
  systemPrompt?: string;
  userPrompt: string;
  temperature: number | null; // null = not sent
  topP: number | null;
  maxOutputTokens: number;
  thinkingLevel: ThinkingLevel | null; // null = no thinking control sent
  jsonOutput?: boolean; // responseMimeType application/json (documented for generateContent)
  signal: AbortSignal;
}

export interface RawGeneration {
  text: string;
  finishReason: string | null;
  blockReason: string | null;
  usage: RawUsage | undefined;
}

export interface Gateway {
  generate(p: GenerateParams): Promise<RawGeneration>;
  // Non-generation connectivity check (model metadata lookup).
  checkKey(p: { apiKey: string; model: string; signal: AbortSignal }): Promise<void>;
}

// Thrown only when the request provably never left the process (nothing was sent, so a
// reservation may be refunded). Anything else is ambiguous and stays counted.
export class NotSentError extends Error {}

// Provider failures reduced to a safe, fixed vocabulary. The SDK's ApiError.message embeds the
// raw provider body, so it is never forwarded or logged.
export class ProviderFailure extends Error {
  constructor(
    readonly status: number | null,
    message: string,
    readonly reason: ProviderReason = reasonForStatus(status),
  ) {
    super(message);
  }
}

function reasonForStatus(status: number | null): ProviderReason {
  if (status === null) return 'network';
  if (status === 401) return 'invalid_key';
  if (status === 403) return 'permission';
  if (status === 404) return 'model_unavailable';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  return 'rejected';
}

// Gemini may report a bad key as HTTP 400 rather than 401. These markers come from observed
// responses, not from the official error reference, so anything that does not match stays 'rejected'.
// The raw text is only tested here; it is never forwarded, stored or logged.
const BAD_KEY_400 = /API_KEY_INVALID|API key not valid|API key expired/i;

export function sanitizeProviderError(e: unknown): ProviderFailure {
  if (e instanceof ProviderFailure) return e;
  const status = e instanceof ApiError && typeof e.status === 'number' ? e.status : null;
  if (status === null) return new ProviderFailure(null, 'The provider request failed (network or transport error).');
  const keyRejected = 'The provider did not accept the API key.';
  if (status === 401) return new ProviderFailure(status, keyRejected);
  if (status === 403) return new ProviderFailure(status, 'The provider refused permission for this request with this API key.');
  if (status === 404) return new ProviderFailure(status, 'The provider does not know this model.');
  if (status === 429) return new ProviderFailure(status, 'The provider rate or quota limit was reached.');
  if (status === 400 && e instanceof ApiError && BAD_KEY_400.test(e.message)) return new ProviderFailure(status, keyRejected, 'invalid_key');
  if (status === 400) return new ProviderFailure(status, 'The provider rejected the request as invalid.');
  if (status >= 500) return new ProviderFailure(status, 'The provider is temporarily unavailable.');
  return new ProviderFailure(status, `The provider returned status ${status}.`);
}

const SDK_LEVEL: Record<ThinkingLevel, SdkThinkingLevel> = {
  minimal: SdkThinkingLevel.MINIMAL,
  low: SdkThinkingLevel.LOW,
  medium: SdkThinkingLevel.MEDIUM,
  high: SdkThinkingLevel.HIGH,
};

export interface GeminiGatewayOptions {
  apiVersion: string;
  deadlineMs: number;
  // Test seams only: the stub transport and an alternate base URL.
  fetch?: HttpOptions['fetch'];
  baseUrl?: string;
}

// The three guards below were pinned by the 2A probes against @google/genai 3.12.0:
//   retryOptions.attempts = 1            -> never more than one HTTP request per call
//   config.automaticContinuation = false -> the SDK never issues hidden follow-up requests
//   apiVersion set explicitly            -> documented /v1beta path (SDK default is v1)
// Each guard is covered by test/gateway.test.ts, so an SDK upgrade that changes them fails CI.
export function createGeminiGateway(opts: GeminiGatewayOptions): Gateway {
  const client = (apiKey: string) =>
    new GoogleGenAI({
      apiKey,
      apiVersion: opts.apiVersion,
      httpOptions: {
        // Backstop only; the application deadline is the authority (the SDK timer cannot rescue a stuck transport).
        timeout: opts.deadlineMs + 2_000,
        retryOptions: { attempts: 1 },
        ...(opts.fetch ? { fetch: opts.fetch } : {}),
        ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}),
      },
    });

  return {
    async generate(p) {
      let ai: GoogleGenAI;
      try {
        ai = client(p.apiKey);
      } catch {
        throw new NotSentError('client construction failed');
      }
      try {
        const res = await ai.models.generateContent({
          model: p.model,
          contents: [{ role: 'user', parts: [{ text: p.userPrompt }] }],
          config: {
            ...(p.systemPrompt ? { systemInstruction: p.systemPrompt } : {}),
            ...(p.temperature !== null ? { temperature: p.temperature } : {}),
            ...(p.topP !== null ? { topP: p.topP } : {}),
            maxOutputTokens: p.maxOutputTokens,
            candidateCount: 1,
            ...(p.jsonOutput ? { responseMimeType: 'application/json' } : {}),
            ...(p.thinkingLevel ? { thinkingConfig: { thinkingLevel: SDK_LEVEL[p.thinkingLevel] } } : {}),
            automaticContinuation: false,
            abortSignal: p.signal,
          },
        });
        const cand = res.candidates?.[0];
        const text = (cand?.content?.parts ?? []).filter((part) => part.text !== undefined && part.thought !== true).map((part) => part.text).join('');
        return {
          text,
          finishReason: cand?.finishReason ? String(cand.finishReason) : null,
          blockReason: res.promptFeedback?.blockReason ? String(res.promptFeedback.blockReason) : null,
          usage: res.usageMetadata,
        };
      } catch (e) {
        throw sanitizeProviderError(e);
      }
    },
    async checkKey(p) {
      let ai: GoogleGenAI;
      try {
        ai = client(p.apiKey);
      } catch {
        throw new NotSentError('client construction failed');
      }
      try {
        const found = await ai.models.get({ model: p.model, config: { abortSignal: p.signal } });
        // A 200 that is not a model record (proxy or captive-portal page) verifies nothing.
        if (typeof found?.name !== 'string' || !found.name.startsWith('models/')) {
          throw new ProviderFailure(null, 'The provider answered with something unexpected, so nothing was verified.', 'bad_response');
        }
      } catch (e) {
        throw sanitizeProviderError(e);
      }
    },
  };
}
