import { vi } from 'vitest';
import { handleProjects, makeProjectsMock } from './mockProjects';
import { ANALYSIS_CRITERIA, computeOverallScore } from '@promptforge/shared';
import type { AnalysisResult, AnalyzeRequest, ApiResult, GenerateRequest, GenerateResult, ModelsInfo, UsageSummary } from '@promptforge/shared';

export interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

export const MODELS: ModelsInfo = {
  lastVerified: '2026-12-21',
  pricingNote: 'Estimated',
  models: [
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', status: 'stable', outputTokenLimit: 65536, recommended: true, samplingIgnored: true, thinking: { supported: true, levels: ['low', 'medium', 'high'], canDisable: false }, pricing: [] },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', status: 'stable', outputTokenLimit: 65536, recommended: true, samplingIgnored: null, thinking: { supported: true, levels: null, canDisable: false }, pricing: [] },
  ],
};

const counters = () => ({ requests: 0, success: 0, failure: 0, blocked: 0, ambiguous: 0, unresolved: 0 });
export function makeUsage(over: Partial<UsageSummary> = {}): UsageSummary {
  return {
    state: 'ok',
    settings: { generationBudget: 30, nonGenerationBudget: 5, defaultMaxOutputTokens: 1024 },
    today: {
      date: '2026-12-21', generation: counters(), nonGeneration: counters(),
      tokens: { prompt: 0, output: 0, thinking: 0, cached: 0, total: 0 }, estimatedCostUsd: 0,
      missingMetrics: { prompt: 0, output: 0, thinking: 0, cached: 0, total: 0, cost: 0 }, byOperation: {},
    },
    remaining: { generation: 30, nonGeneration: 5 }, inFlight: 0, orphans: 0, history: [], costIsEstimate: true,
    ...over,
  };
}

export const okResult = (over: Partial<GenerateResult> = {}): GenerateResult => ({
  requestId: 'r', outcome: 'completed', responseText: 'Hello from the mock', finishReason: 'STOP', blockReason: null,
  metrics: { latencyMs: 812, promptTokens: 12, outputTokens: 34, thinkingTokens: 5, cachedTokens: 0, totalTokens: 51, estimatedCostUsd: 0.000123, costIsEstimate: true },
  appliedConfig: { model: 'gemini-3.1-flash-lite', temperature: 1, topP: 0.95, maxOutputTokens: 1024, thinking: { mode: 'off' } },
  replayed: false, ...over,
});

export const okEvaluation = (over: Record<string, unknown> = {}) => ({
  requestId: 'r', outcome: 'evaluated', model: 'gemini-3.1-flash-lite', finishReason: 'STOP', blockReason: null, replayed: false,
  metrics: { latencyMs: 1500, promptTokens: 500, outputTokens: 600, thinkingTokens: null, cachedTokens: null, totalTokens: 1100, estimatedCostUsd: null, costIsEstimate: true },
  assessment: {
    scores: Object.fromEntries(['clarity', 'specificity', 'context', 'constraints', 'taskDefinition', 'outputFormat', 'intentPreservation', 'tokenEfficiency'].map((c, i) => [c, { a: 50 + i, b: 70 - i, note: `Note about ${c}.` }])),
    a: { strengths: ['A is short'], weaknesses: ['A is vague'], missingRequirements: ['A lacks audience'], unnecessaryInstructions: [] },
    b: { strengths: ['B names the audience'], weaknesses: [], missingRequirements: [], unnecessaryInstructions: ['B repeats the length rule'] },
    recommendation: { verdict: 'B', reasoning: 'B is more specific.' },
  },
  ...over,
});
const sideOk = (text: string, latencyMs: number) => ({ ok: true, result: { ...okResult({ responseText: text }), metrics: { latencyMs, promptTokens: 10, outputTokens: 20, thinkingTokens: null, cachedTokens: null, totalTokens: 30, estimatedCostUsd: 0.0001, costIsEstimate: true } } });
export const okRun = (over: Record<string, unknown> = {}) => ({ requestId: 'r', status: 'complete', replayed: false, sides: [sideOk('{"answer": 1}', 800), sideOk('plain text output', 400)], ...over });

let active: MockApi | null = null;
export const currentMockApi = () => active;
export function uninstallMockApi() {
  active = null;
  vi.unstubAllGlobals();
}

export const okAnalysis = (over: Partial<AnalysisResult> = {}): AnalysisResult => {
  const scores = Object.fromEntries(ANALYSIS_CRITERIA.map((c, i) => [c, { score: 40 + i * 10, rationale: `Because ${c}.` }])) as never;
  return {
    requestId: 'r', outcome: 'analyzed', model: 'gemini-3.1-flash-lite',
    analysis: { scores, strengths: ['Has a verb'], weaknesses: ['No audience'], missingRequirements: ['Audience'], recommendations: ['Name the audience'], optimizedPrompt: 'Write a short summary for [audience].', intentNote: 'Kept the summary request.' },
    overallScore: computeOverallScore(scores), finishReason: 'STOP', blockReason: null,
    metrics: { latencyMs: 2100, promptTokens: 300, outputTokens: 400, thinkingTokens: null, cachedTokens: null, totalTokens: 700, estimatedCostUsd: null, costIsEstimate: true },
    replayed: false, ...over,
  };
};

const EXTERNAL_RE = /^POST \/api\/projects\/[^/]+\/(generate-prompt|memory\/summarize)$/;
const EXTERNAL = new Set(['POST /api/generate', 'POST /api/key/test', 'POST /api/analyze', 'POST /api/compare/evaluate', 'POST /api/compare/run']);
const isExternal = (c: { method: string; path: string }) => EXTERNAL.has(`${c.method} ${c.path}`) || EXTERNAL_RE.test(`${c.method} ${c.path}`);

// In-memory stand-in for the local backend. Gemini is never contacted: this replaces fetch.
export function installMockApi(init: { key?: boolean; usage?: UsageSummary } = {}) {
  const s = {
    key: init.key ?? false,
    usage: init.usage ?? makeUsage(),
    calls: [] as Call[],
    generate: (...args: [GenerateRequest]): Promise<ApiResult<GenerateResult>> => (void args, Promise.resolve({ ok: true, data: okResult() })),
    testKey: (): Promise<ApiResult<{ reachable: true; model: string }>> => Promise.resolve({ ok: true, data: { reachable: true, model: 'gemini-3.8-flash' } }),
    analyze: (...args: [AnalyzeRequest]): Promise<ApiResult<AnalysisResult>> => (void args, Promise.resolve({ ok: true, data: okAnalysis() })),
    compareEvaluate: (...args: [unknown]): Promise<ApiResult<unknown>> => (void args, Promise.resolve({ ok: true, data: okEvaluation() })),
    compareRun: (...args: [unknown]): Promise<ApiResult<unknown>> => (void args, Promise.resolve({ ok: true, data: okRun() })),
    unreachable: false,
    pj: makeProjectsMock(),
    externalCalls: () => s.calls.filter(isExternal),
  };
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    s.calls.push({ method, path, headers: (init?.headers ?? {}) as Record<string, string>, body });
    if (s.unreachable) throw new TypeError('Failed to fetch');
    const reply = (r: unknown) => new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json' } });
    const ok = (data: unknown) => reply({ ok: true, data });
    switch (`${method} ${path}`) {
      case 'GET /api/key/status': return ok({ configured: s.key });
      case 'GET /api/models': return ok(MODELS);
      case 'GET /api/usage': return ok(s.usage);
      case 'PUT /api/key': s.key = true; return ok({ configured: true });
      case 'DELETE /api/key': s.key = false; return ok({ configured: false });
      case 'POST /api/key/test': { const r = await s.testKey(); if (r.ok) s.usage.remaining.nonGeneration--; return reply(r); }
      case 'POST /api/analyze': { const r = await s.analyze(body as AnalyzeRequest); if (r.ok || r.error.code !== 'INVALID_INPUT') s.usage.remaining.generation--; return reply(r); }
      case 'POST /api/generate': { const r = await s.generate(body as GenerateRequest); if (r.ok || r.error.code !== 'INVALID_INPUT') s.usage.remaining.generation--; return reply(r); }
      case 'POST /api/compare/evaluate': { const r = await s.compareEvaluate(body); if (r.ok || r.error.code !== 'INVALID_INPUT') s.usage.remaining.generation--; return reply(r); }
      case 'POST /api/compare/run': { const r = await s.compareRun(body); if (r.ok || r.error.code !== 'INVALID_INPUT') s.usage.remaining.generation -= 2; return reply(r); }
      case 'PUT /api/usage/settings': s.usage = { ...s.usage, settings: { ...s.usage.settings, ...body } }; return ok(s.usage);
      case 'POST /api/usage/reset': s.usage = makeUsage(); return ok(s.usage);
      default: {
        const p = handleProjects(s.pj, method, path, body as Record<string, unknown> | undefined);
        if (p) {
          if (isExternal({ method, path }) && (p.ok || (p.error && p.error.code !== 'INVALID_INPUT'))) s.usage.remaining.generation--;
          return reply(p);
        }
        return reply({ ok: false, error: { code: 'NOT_FOUND', message: 'Not found.' } });
      }
    }
  });
  active = s;
  return s;
}
export type MockApi = ReturnType<typeof installMockApi>;
