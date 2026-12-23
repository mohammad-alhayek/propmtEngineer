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
  analyzePromptChars: 20_000,
} as const;

// ---- Project limits (Phase 5). The server rejects excess input; nothing is truncated or silently evicted. ----
export const PROJECT_LIMITS = {
  projects: 50,
  nameChars: 100,
  knowledgeFiles: 30,
  knowledgeFileChars: 100_000,
  instructionsChars: 20_000,
  memoryChars: 30_000,
  reportChars: 30_000,
  taskChars: 10_000,
  noteChars: 200,
  memoryVersions: 50,
  historyEntries: 100,
  generatedPromptChars: 40_000,
  projectBytes: 5 * 1024 * 1024,
  contextBudgetMin: 4_000,
  contextBudgetMax: 100_000,
  contextBudgetDefault: 24_000,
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
  | 'ANALYSIS_INVALID'
  | 'GENERATION_INVALID'
  | 'CONTEXT_TOO_LARGE'
  | 'CONFLICT'
  | 'LIMIT_EXCEEDED'
  | 'SECRET_DETECTED'
  | 'PROJECT_DATA_CORRUPT'
  | 'PROJECT_INCOMPLETE'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'INTERNAL';

// Why a provider request failed, as a fixed vocabulary. Never derived text from the provider.
export type ProviderReason =
  | 'invalid_key'
  | 'permission'
  | 'model_unavailable'
  | 'rate_limited'
  | 'network'
  | 'unavailable'
  | 'rejected'
  | 'bad_response';

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string; reason?: ProviderReason } };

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

export type UsageOperation = 'generate' | 'analyze' | 'projectGenerate' | 'memorySummarize' | 'compare' | 'enhance' | 'evaluate' | 'keyTest';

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
  // Where the entry came from. Optional, so data saved before Phase 6 still reads.
  source?: 'project' | 'analyzer' | 'playground' | 'comparison' | 'manual';
}

// ---- Prompt analysis (Phase 4) ----
export const ANALYSIS_CRITERIA = ['clarity', 'context', 'specificity', 'constraints', 'taskDefinition', 'outputFormat'] as const;
export type AnalysisCriterion = (typeof ANALYSIS_CRITERIA)[number];

// The documented rubric. Used verbatim to instruct the analyzer and to explain scores in the UI.
// Weights sum to 100. Scores are the model's subjective judgement; the overall score is computed locally.
export const ANALYSIS_RUBRIC: Record<AnalysisCriterion, { label: string; weight: number; description: string }> = {
  clarity: { label: 'Clarity', weight: 20, description: 'Plain, unambiguous wording; one reasonable reading.' },
  context: { label: 'Context', weight: 15, description: 'Background, audience and purpose the task needs are given.' },
  specificity: { label: 'Specificity', weight: 20, description: 'Concrete details instead of vague words such as "good" or "some".' },
  constraints: { label: 'Constraints', weight: 15, description: 'Limits and rules that matter (length, scope, tone, things to avoid) are stated.' },
  taskDefinition: { label: 'Task definition', weight: 20, description: 'The action to perform and the success criteria are explicit.' },
  outputFormat: { label: 'Output format', weight: 10, description: 'The shape of the answer (structure, language, length) is specified.' },
};

export const SCORE_BANDS = [
  { min: 90, label: 'Excellent', meaning: 'Little or nothing to improve.' },
  { min: 75, label: 'Good', meaning: 'Works well; minor gaps.' },
  { min: 50, label: 'Fair', meaning: 'Usable but with notable gaps.' },
  { min: 25, label: 'Weak', meaning: 'Major gaps; results will vary widely.' },
  { min: 0, label: 'Poor', meaning: 'Barely defines a task.' },
] as const;

export const scoreBand = (score: number) => SCORE_BANDS.find((b) => score >= b.min) ?? SCORE_BANDS[SCORE_BANDS.length - 1]!;

export interface CriterionScore {
  score: number; // integer 0-100, subjective
  rationale: string;
}

export interface AnalysisContent {
  scores: Record<AnalysisCriterion, CriterionScore>;
  strengths: string[];
  weaknesses: string[];
  missingRequirements: string[];
  recommendations: string[];
  optimizedPrompt: string;
  intentNote: string;
}

// Weighted mean of the six sub-scores, rounded. Computed locally: the model never supplies it.
export function computeOverallScore(scores: Record<AnalysisCriterion, { score: number }>): number {
  let sum = 0;
  for (const c of ANALYSIS_CRITERIA) sum += scores[c].score * ANALYSIS_RUBRIC[c].weight;
  return Math.round(sum / ANALYSIS_CRITERIA.reduce((n, c) => n + ANALYSIS_RUBRIC[c].weight, 0));
}

// Rough local estimate (about 4 characters per token). NOT a provider count; always shown as approximate.
export const estimateTokens = (text: string): number => (text.length === 0 ? 0 : Math.ceil(text.length / 4));

export interface AnalyzeRequest {
  requestId: string;
  prompt: string;
  model: string;
}

export interface AnalysisResult {
  requestId: string;
  // analyzed: structured analysis present. blocked: the provider withheld output; there is no analysis.
  outcome: 'analyzed' | 'blocked';
  model: string;
  analysis: AnalysisContent | null;
  overallScore: number | null; // computed locally from the six scores
  finishReason: string | null;
  blockReason: string | null;
  // Usage, latency and cost of the analysis request itself (not of running the analyzed prompt).
  metrics: Metrics;
  replayed: boolean;
}

// ---- Projects (Phase 5) ----
export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  contextBudgetTokens: number;
  instructionsSet: boolean;
  knowledgeCount: number;
  memoryVersion: number; // 0 = no memory yet
  historyCount: number;
}

export interface KnowledgeMeta {
  id: string;
  name: string; // display only; never a path
  chars: number;
  alwaysInclude: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface KnowledgeFile extends KnowledgeMeta {
  content: string;
}

export interface ProjectInstructions {
  content: string;
  revision: number; // 0 = not set yet
  updatedAt: string | null;
}

export type MemorySource = 'manual' | 'report' | 'restore';
export interface MemoryVersion {
  version: number;
  content: string;
  createdAt: string;
  source: MemorySource;
  note?: string;
  restoredFrom?: number;
}
export type MemoryVersionMeta = Omit<MemoryVersion, 'content'> & { chars: number };

export interface MemoryState {
  version: number; // 0 = none
  current: MemoryVersion | null;
}

export interface ContextItem {
  kind: 'system' | 'instructions' | 'memory' | 'knowledge' | 'task';
  ref?: string; // knowledge id
  name?: string;
  chars: number;
  estTokens: number; // ≈ approx., includes a safety margin
  mandatory: boolean;
  status: 'included' | 'excluded';
  reason?: 'over-budget' | 'not-selected';
}
export interface ContextPlan {
  items: ContextItem[];
  estTokensTotal: number; // included items only, ≈ approx.
  budgetTokens: number;
  fits: boolean; // false when the mandatory items alone exceed the budget
  needsApproval: boolean; // an optional file wanted by the user was excluded for budget
  snapshot: string; // binds an approval to this exact content
}
export interface ContextPreviewRequest {
  task: string;
  knowledgeIds: string[];
}
export interface ContextPreview {
  plan: ContextPlan;
  text: string; // exactly what the user content will contain (boundary markers shown as placeholders)
}

export interface GenerateProjectRequest {
  requestId: string;
  model: string;
  task: string;
  knowledgeIds: string[];
  acceptedSnapshot?: string;
}
export interface GeneratedPrompt {
  prompt: string;
  notes: string[];
}
export interface HistoryEntry {
  id: string;
  createdAt: string;
  model: string;
  task: string;
  prompt: string;
  notes: string[];
  context: { memoryVersion: number; knowledge: { id: string; name: string }[]; estTokens: number };
}
export type HistoryMeta = Omit<HistoryEntry, 'prompt' | 'notes'> & { promptChars: number };

export interface ProjectGenerateResult {
  requestId: string;
  projectId: string;
  outcome: 'generated' | 'blocked';
  model: string;
  generated: GeneratedPrompt | null;
  historyEntryId: string | null;
  historySaved: boolean;
  historyNote: string | null;
  plan: ContextPlan;
  finishReason: string | null;
  blockReason: string | null;
  metrics: Metrics;
  replayed: boolean;
}

export interface SummarizeMemoryRequest {
  requestId: string;
  model: string;
  report: string;
  baseVersion: number;
}
export interface MemoryProposal {
  baseVersion: number;
  proposedContent: string;
  summary: string[];
}
export interface SummarizeMemoryResult {
  requestId: string;
  projectId: string;
  outcome: 'proposed' | 'blocked';
  model: string;
  proposal: MemoryProposal | null;
  finishReason: string | null;
  blockReason: string | null;
  metrics: Metrics;
  replayed: boolean;
}

// ---- Prompt comparison (Phase 6) ----
export const COMPARE_CRITERIA = ['clarity', 'specificity', 'context', 'constraints', 'taskDefinition', 'outputFormat', 'intentPreservation', 'tokenEfficiency'] as const;
export type CompareCriterion = (typeof COMPARE_CRITERIA)[number];
export const COMPARE_CRITERION_LABELS: Record<CompareCriterion, string> = {
  clarity: 'Clarity',
  specificity: 'Specificity',
  context: 'Context',
  constraints: 'Constraints',
  taskDefinition: 'Task definition',
  outputFormat: 'Output format',
  intentPreservation: 'Intent preservation',
  tokenEfficiency: 'Token efficiency',
};

export interface CompareEvaluationRequest {
  requestId: string;
  model: string;
  promptA: string;
  promptB: string;
  confirm: true;
}
export interface PromptFindings {
  strengths: string[];
  weaknesses: string[];
  missingRequirements: string[];
  unnecessaryInstructions: string[];
}
export interface CompareAssessment {
  scores: Record<CompareCriterion, { a: number; b: number; note: string }>; // subjective, 0-100
  a: PromptFindings;
  b: PromptFindings;
  recommendation: { verdict: 'A' | 'B' | 'none'; reasoning: string }; // 'none' = no clear preference
}
export interface CompareEvaluationResult {
  requestId: string;
  outcome: 'evaluated' | 'blocked';
  model: string;
  assessment: CompareAssessment | null;
  finishReason: string | null;
  blockReason: string | null;
  metrics: Metrics; // of the evaluation request itself
  replayed: boolean;
}

export interface CompareRunRequest {
  requestId: string;
  config: ModelConfig;
  a: PromptInput;
  b: PromptInput;
  confirm: true;
}
export type SideRun = { ok: true; result: GenerateResult } | { ok: false; error: { code: ErrorCode; message: string; reason?: ProviderReason } };
export interface CompareRunResult {
  requestId: string;
  status: 'complete' | 'partial' | 'failed';
  sides: [SideRun, SideRun];
  replayed: boolean;
}

// Best-effort scan for secret-shaped strings, used before anything is stored or sent. It is a guard,
// not a guarantee: it cannot recognise every format. It returns a generic label and NEVER the match.
const SECRET_PATTERNS: [RegExp, string][] = [
  [/AIza[0-9A-Za-z_-]{30,}/, 'a Google API key'],
  [/\bAQ\.[0-9A-Za-z_-]{30,}/, 'a Google API key'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'an API key (sk-…)'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/, 'a GitHub token'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, 'an AWS access key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]{30,}=*/, 'a bearer token'],
  [/\b(?:api[_-]?key|secret|token|password|passwd|pwd|client[_-]?secret)\b["']?\s*[:=]\s*["']?[A-Za-z0-9_\-./+=]{20,}/i, 'a key/secret assignment'],
];

export function scanSecrets(text: string): string | null {
  for (const [re, label] of SECRET_PATTERNS) if (re.test(text)) return label;
  return null;
}
