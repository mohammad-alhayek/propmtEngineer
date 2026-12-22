import type {
  AnalysisResult,
  AnalyzeRequest,
  ApiResult,
  ErrorCode,
  GenerateRequest,
  GenerateResult,
  KeyStatus,
  KeyTestResult,
  ModelsInfo,
  UsageSettings,
  UsageSummary,
} from '@promptforge/shared';

// Client-side only: the request never produced a server answer.
export type ClientErrorCode = ErrorCode | 'UNREACHABLE';
export type ClientResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ClientErrorCode; message: string } };

async function call<T>(method: string, path: string, body?: unknown): Promise<ClientResult<T>> {
  const mutating = method !== 'GET';
  try {
    const res = await fetch(path, {
      method,
      headers: mutating ? { 'X-PromptForge': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) } : {},
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json()) as ApiResult<T>;
    if (typeof json === 'object' && json !== null && 'ok' in json) return json;
  } catch {
    /* fall through */
  }
  return { ok: false, error: { code: 'UNREACHABLE', message: 'Cannot reach the local PromptForge server. Is it running?' } };
}

// Local routes: safe to call on load. External routes (testKey, generate) are only ever
// called from explicit button handlers.
export const api = {
  getKeyStatus: () => call<KeyStatus>('GET', '/api/key/status'),
  getModels: () => call<ModelsInfo>('GET', '/api/models'),
  getUsage: () => call<UsageSummary>('GET', '/api/usage'),
  putKey: (apiKey: string) => call<KeyStatus>('PUT', '/api/key', { apiKey }),
  deleteKey: () => call<KeyStatus>('DELETE', '/api/key'),
  putSettings: (s: Partial<UsageSettings>) => call<UsageSummary>('PUT', '/api/usage/settings', s),
  resetUsage: () => call<UsageSummary>('POST', '/api/usage/reset', { confirm: true }),
  testKey: (model?: string) => call<KeyTestResult>('POST', '/api/key/test', model ? { model } : {}),
  analyze: (req: AnalyzeRequest) => call<AnalysisResult>('POST', '/api/analyze', req),
  generate: (req: GenerateRequest) => call<GenerateResult>('POST', '/api/generate', req),
};
