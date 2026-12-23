import type {
  AnalysisResult,
  AnalyzeRequest,
  CompareEvaluationRequest,
  CompareEvaluationResult,
  CompareRunRequest,
  CompareRunResult,
  ApiResult,
  ErrorCode,
  GenerateRequest,
  GenerateResult,
  KeyStatus,
  KeyTestResult,
  ModelsInfo,
  ProviderReason,
  ContextPreview,
  ContextPreviewRequest,
  GenerateProjectRequest,
  HistoryEntry,
  HistoryMeta,
  KnowledgeFile,
  KnowledgeMeta,
  MemorySource,
  MemoryState,
  MemoryVersion,
  MemoryVersionMeta,
  Project,
  ProjectGenerateResult,
  ProjectInstructions,
  SummarizeMemoryRequest,
  SummarizeMemoryResult,
  UsageSettings,
  UsageSummary,
} from '@promptforge/shared';

// Client-side only: the request never produced a server answer.
export type ClientErrorCode = ErrorCode | 'UNREACHABLE';
export type ClientResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ClientErrorCode; message: string; reason?: ProviderReason } };

// Backstop for the connection test only: the server gives up on the provider after 15 s, so this
// fires when the local server itself stops answering. It guarantees the button recovers.
export const KEY_TEST_TIMEOUT_MS = 20_000;

export interface ProjectListData {
  projects: Project[];
  corruptIds: string[];
}

async function call<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<ClientResult<T>> {
  const mutating = method !== 'GET';
  const signal = timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs);
  try {
    const res = await fetch(path, {
      method,
      headers: mutating ? { 'X-PromptForge': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) } : {},
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    });
    const json = (await res.json()) as ApiResult<T>;
    if (typeof json === 'object' && json !== null && 'ok' in json) return json;
  } catch {
    /* fall through */
  }
  if (signal?.aborted) return { ok: false, error: { code: 'PROVIDER_TIMEOUT', message: 'The connection test did not answer in time, so the key is not verified.' } };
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
  testKey: (model?: string) => call<KeyTestResult>('POST', '/api/key/test', model ? { model } : {}, KEY_TEST_TIMEOUT_MS),
  analyze: (req: AnalyzeRequest) => call<AnalysisResult>('POST', '/api/analyze', req),
  generate: (req: GenerateRequest) => call<GenerateResult>('POST', '/api/generate', req),

  // Comparison: both are external and only ever called from explicit, confirmed button handlers.
  compareEvaluate: (req: CompareEvaluationRequest) => call<CompareEvaluationResult>('POST', '/api/compare/evaluate', req),
  compareRun: (req: CompareRunRequest) => call<CompareRunResult>('POST', '/api/compare/run', req),

  // Projects. Everything below is local except generatePrompt and summarizeMemory (explicit clicks only).
  listProjects: () => call<ProjectListData>('GET', '/api/projects'),
  createProject: (name: string) => call<Project>('POST', '/api/projects', { name }),
  getProject: (id: string) => call<Project>('GET', `/api/projects/${id}`),
  updateProject: (id: string, patch: { name?: string; contextBudgetTokens?: number; baseRevision: number }) => call<Project>('PATCH', `/api/projects/${id}`, patch),
  deleteProject: (id: string) => call<{ deleted: true }>('DELETE', `/api/projects/${id}?confirm=${id}`),
  getInstructions: (id: string) => call<ProjectInstructions>('GET', `/api/projects/${id}/instructions`),
  putInstructions: (id: string, content: string, baseRevision: number) => call<ProjectInstructions>('PUT', `/api/projects/${id}/instructions`, { content, baseRevision }),
  listKnowledge: (id: string) => call<KnowledgeMeta[]>('GET', `/api/projects/${id}/knowledge`),
  getKnowledge: (id: string, fileId: string) => call<KnowledgeFile>('GET', `/api/projects/${id}/knowledge/${fileId}`),
  addKnowledge: (id: string, f: { name: string; content: string; alwaysInclude: boolean }) => call<KnowledgeMeta>('POST', `/api/projects/${id}/knowledge`, f),
  updateKnowledge: (id: string, fileId: string, patch: { name?: string; content?: string; alwaysInclude?: boolean; baseRevision: number }) => call<KnowledgeMeta>('PUT', `/api/projects/${id}/knowledge/${fileId}`, patch),
  deleteKnowledge: (id: string, fileId: string) => call<{ deleted: true }>('DELETE', `/api/projects/${id}/knowledge/${fileId}`),
  previewContext: (id: string, req: ContextPreviewRequest) => call<ContextPreview>('POST', `/api/projects/${id}/context/preview`, req),
  generatePrompt: (id: string, req: GenerateProjectRequest) => call<ProjectGenerateResult>('POST', `/api/projects/${id}/generate-prompt`, req),
  listHistory: (id: string) => call<HistoryMeta[]>('GET', `/api/projects/${id}/history`),
  getHistory: (id: string, entryId: string) => call<HistoryEntry>('GET', `/api/projects/${id}/history/${entryId}`),
  deleteHistory: (id: string, entryId: string) => call<{ deleted: true }>('DELETE', `/api/projects/${id}/history/${entryId}`),
  getMemory: (id: string) => call<MemoryState>('GET', `/api/projects/${id}/memory`),
  listMemoryVersions: (id: string) => call<{ versions: MemoryVersionMeta[]; unreadable: number[] }>('GET', `/api/projects/${id}/memory/versions`),
  getMemoryVersion: (id: string, n: number) => call<MemoryVersion>('GET', `/api/projects/${id}/memory/versions/${n}`),
  summarizeMemory: (id: string, req: SummarizeMemoryRequest) => call<SummarizeMemoryResult>('POST', `/api/projects/${id}/memory/summarize`, req),
  applyMemory: (id: string, b: { baseVersion: number; content: string; source: MemorySource; note?: string }) => call<MemoryVersion>('POST', `/api/projects/${id}/memory/apply`, b),
  restoreMemory: (id: string, version: number, baseVersion: number) => call<MemoryVersion>('POST', `/api/projects/${id}/memory/restore`, { version, baseVersion }),
};
