import { ApiError, GoogleGenAI, ThinkingLevel as SdkThinkingLevel } from '@google/genai';
import type { HttpOptions } from '@google/genai';
import type { ThinkingLevel } from '@promptforge/shared';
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
  ) {
    super(message);
  }
}

export function sanitizeProviderError(e: unknown): ProviderFailure {
  const status = e instanceof ApiError && typeof e.status === 'number' ? e.status : null;
  if (status === null) return new ProviderFailure(null, 'The provider request failed (network or transport error).');
  if (status === 401 || status === 403) return new ProviderFailure(status, 'The provider rejected the API key or the request is not permitted.');
  if (status === 404) return new ProviderFailure(status, 'The provider does not know this model.');
  if (status === 429) return new ProviderFailure(status, 'The provider rate or quota limit was reached.');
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
        await ai.models.get({ model: p.model, config: { abortSignal: p.signal } });
      } catch (e) {
        throw sanitizeProviderError(e);
      }
    },
  };
}
