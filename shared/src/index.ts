// Shared contracts between client and server.
// Domain types for the Phase 2 backend. Client-side types (saved prompts, comparisons...)
// arrive with the phases that use them.

export const APP_NAME = 'PromptForge';
// Single source of truth for local addressing. The server listens on these and the
// Vite dev proxy targets them, so the two cannot drift apart silently.
export const LOOPBACK_HOST = '127.0.0.1';
export const DEFAULT_SERVER_PORT = 3001;
export const DEFAULT_CLIENT_PORT = 5173;

// ---- Limits (enforced by the server; the client may use them for early feedback) ----
export const LIMITS = {
  systemPromptChars: 20_000,
  userPromptChars: 50_000,
  requestBodyBytes: 100 * 1024,
  requestIdMin: 8,
  requestIdMax: 64,
  apiKeyMin: 10,
  apiKeyMax: 512,
  budgetMax: 10_000,
} as const;

export type ErrorCode =
  | 'BUDGET_EXCEEDED'
  | 'BUSY'
  | 'NO_KEY'
  | 'PROVIDER_ERROR'
  | 'PROVIDER_TIMEOUT'
  | 'INVALID_INPUT'
  | 'USAGE_FILE_CORRUPT'
  | 'USAGE_UNRELIABLE'
  | 'IDEMPOTENCY_CONFLICT'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'INTERNAL';

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string } };

export interface HealthInfo {
  name: string;
  status: 'ok';
}

// ---- Prompt and model configuration ----
export interface PromptInput {
  systemPrompt?: string;
  userPrompt: string;
}

export const THINKING_LEVELS = ['minimal', 'low', 'medium', 'high'] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

// `off` means "the app sends no thinking control" (provider default behaviour). It does not
// claim thinking is disabled: a model may think regardless (see ModelInfo.thinking.canDisable).
// `budget` is part of the contract but is rejected for every model until verified.
export type ThinkingConfig =
  | { mode: 'off' }
  | { mode: 'level'; level: ThinkingLevel }
  | { mode: 'budget'; budgetTokens: number };

export interface ModelConfig {
  model: string;
  temperature: number;
  topP: number;
  maxOutputTokens: number;
  thinking?: ThinkingConfig;
}

export interface GenerateRequest {
  requestId: string;
  input: PromptInput;
  config: ModelConfig;
}

// ---- Metrics ----
// Every provider-derived value is `null` when the provider did not report it.
export interface Metrics {
  latencyMs: number;
  promptTokens: number | null;
  outputTokens: number | null;
  thinkingTokens: number | null;
  cachedTokens: number | null;
  totalTokens: number | null;
  estimatedCostUsd: number | null;
  costIsEstimate: true;
}

// completed: usable text, finished normally.
// truncated: output limit reached (MAX_TOKENS); text is partial.
// incomplete: any other non-STOP finish with text (e.g. CONTINUATION); text is partial.
// blocked: no usable text because the prompt or the output was blocked. NOT a success.
export type GenerationOutcome = 'completed' | 'truncated' | 'incomplete' | 'blocked';

export interface GenerateResult {
  requestId: string;
  outcome: GenerationOutcome;
  responseText: string;
  finishReason: string | null;
  blockReason: string | null;
  metrics: Metrics;
  // The configuration actually sent to the provider (ignored sampling params are omitted).
  appliedConfig: { model: string; temperature: number | null; topP: number | null; maxOutputTokens: number; thinking: ThinkingConfig };
  // True when this response is a stored replay of an earlier identical request (no new provider call).
  replayed: boolean;
}

export interface KeyStatus {
  configured: boolean;
}

export interface KeyTestResult {
  reachable: true;
  model: string;
}

// ---- Models ----
export interface ModelPricingEntry {
  effectiveFrom: string;
  effectiveThrough?: string;
  inputPerM: number;
  cachedInputPerM: number;
  outputPerM: number;
}

export interface ModelInfo {
  id: string;
  label: string;
  status: 'stable';
  outputTokenLimit: number;
  thinking: { supported: boolean; levels: ThinkingLevel[] | null; canDisable: boolean };
  samplingIgnored: boolean | null;
  pricing: ModelPricingEntry[];
  recommended: boolean;
}

export interface ModelsInfo {
  lastVerified: string;
  pricingNote: string;
  models: ModelInfo[];
}

// ---- Usage ----
export type UsageState = 'ok' | 'blocked' | 'degraded';

export interface UsageSettings {
  generationBudget: number;
  nonGenerationBudget: number;
  defaultMaxOutputTokens: number;
}

export interface UsageCounters {
  requests: number;
  success: number;
  failure: number;
  blocked: number;
  ambiguous: number;
  unresolved: number;
}

export type UsageOperation = 'generate' | 'compare' | 'enhance' | 'evaluate' | 'keyTest';

export interface UsageDay {
  date: string;
  generation: UsageCounters;
  nonGeneration: UsageCounters;
  tokens: { prompt: number; output: number; thinking: number; cached: number; total: number };
  estimatedCostUsd: number;
  // Number of settled requests whose value was unavailable, per metric.
  missingMetrics: { prompt: number; output: number; thinking: number; cached: number; total: number; cost: number };
  byOperation: Partial<Record<UsageOperation, { requests: number; success: number; failure: number; blocked: number; ambiguous: number }>>;
}

export interface UsageSummary {
  state: UsageState;
  settings: UsageSettings;
  today: UsageDay;
  remaining: { generation: number; nonGeneration: number };
  inFlight: number;
  // Requests that passed the application deadline but whose provider-side outcome is unconfirmed.
  orphans: number;
  history: UsageDay[];
  costIsEstimate: true;
}

export interface UsageResetRequest {
  confirm: true;
}

// ---- Saved prompts (client-side storage; Phase 3 saves a result, Phase 4 adds the Library UI) ----
export interface RunResult {
  id: string;
  input: PromptInput;
  config: ModelConfig;
  responseText: string;
  outcome: GenerationOutcome;
  metrics: Metrics;
  createdAt: string;
}

export interface SavedPrompt {
  id: string;
  title: string;
  prompt: PromptInput;
  category: string;
  tags: string[];
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  lastRun?: RunResult;
}
