import { LIMITS, THINKING_LEVELS } from '@promptforge/shared';
import type { AnalyzeRequest, GenerateRequest, ModelConfig, ModelInfo, PromptInput, ThinkingConfig, UsageSettings } from '@promptforge/shared';
import type { Registry } from './models.js';

export class ValidationError extends Error {}
const fail = (m: string): never => {
  throw new ValidationError(m);
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function onlyKeys(o: Record<string, unknown>, allowed: string[], where: string): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) fail(`${where}: unknown field "${k}".`);
}

export function validateRequestId(v: unknown): string {
  if (typeof v !== 'string' || v.length < LIMITS.requestIdMin || v.length > LIMITS.requestIdMax || !/^[A-Za-z0-9_-]+$/.test(v)) {
    return fail(`requestId must be ${LIMITS.requestIdMin}-${LIMITS.requestIdMax} characters of A-Z a-z 0-9 _ -.`);
  }
  return v;
}

export function validatePromptInput(v: unknown): PromptInput {
  if (!isObj(v)) return fail('input must be an object.');
  onlyKeys(v, ['systemPrompt', 'userPrompt'], 'input');
  const user = v['userPrompt'];
  if (typeof user !== 'string' || user.trim().length === 0) return fail('userPrompt must be a non-empty string.');
  if (user.length > LIMITS.userPromptChars) return fail(`userPrompt exceeds ${LIMITS.userPromptChars} characters.`);
  const sys = v['systemPrompt'];
  if (sys !== undefined) {
    if (typeof sys !== 'string') return fail('systemPrompt must be a string.');
    if (sys.length > LIMITS.systemPromptChars) return fail(`systemPrompt exceeds ${LIMITS.systemPromptChars} characters.`);
  }
  return { userPrompt: user, ...(typeof sys === 'string' && sys.trim() !== '' ? { systemPrompt: sys } : {}) };
}

function validateThinking(v: unknown, model: ModelInfo): ThinkingConfig {
  if (v === undefined) return { mode: 'off' };
  if (!isObj(v)) return fail('thinking must be an object.');
  switch (v['mode']) {
    case 'off':
      onlyKeys(v, ['mode'], 'thinking');
      return { mode: 'off' };
    case 'level': {
      onlyKeys(v, ['mode', 'level'], 'thinking');
      const level = v['level'];
      if (typeof level !== 'string' || !(THINKING_LEVELS as readonly string[]).includes(level)) return fail('thinking.level is not a known level.');
      if (!model.thinking.levels) return fail(`Thinking control is not available for ${model.id}.`);
      if (!model.thinking.levels.includes(level as (typeof THINKING_LEVELS)[number])) {
        return fail(`Thinking level "${level}" is not supported by ${model.id}.`);
      }
      return { mode: 'level', level: level as (typeof THINKING_LEVELS)[number] };
    }
    case 'budget':
      // Budget semantics are unverified for generateContent; rejected for every model.
      return fail('Thinking budgets are not supported.');
    default:
      return fail('thinking.mode must be "off" or "level".');
  }
}

export function validateModelConfig(v: unknown, registry: Registry): { config: ModelConfig; model: ModelInfo } {
  if (!isObj(v)) return fail('config must be an object.');
  onlyKeys(v, ['model', 'temperature', 'topP', 'maxOutputTokens', 'thinking'], 'config');
  const id = v['model'];
  if (typeof id !== 'string') return fail('config.model must be a string.');
  const model = registry.get(id);
  if (!model) return fail('Unknown model.');
  const t = v['temperature'];
  if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > 2) return fail('temperature must be a number in [0, 2].');
  const p = v['topP'];
  if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) return fail('topP must be a number in [0, 1].');
  const max = v['maxOutputTokens'];
  if (!isInt(max) || max < 1 || max > model.outputTokenLimit) return fail(`maxOutputTokens must be an integer in [1, ${model.outputTokenLimit}].`);
  const thinking = validateThinking(v['thinking'], model);
  return { config: { model: id, temperature: t, topP: p, maxOutputTokens: max, thinking }, model };
}

export function validateGenerateRequest(body: unknown, registry: Registry): { req: GenerateRequest; model: ModelInfo } {
  if (!isObj(body)) return fail('Request body must be a JSON object.');
  onlyKeys(body, ['requestId', 'input', 'config'], 'request');
  const requestId = validateRequestId(body['requestId']);
  const input = validatePromptInput(body['input']);
  const { config, model } = validateModelConfig(body['config'], registry);
  return { req: { requestId, input, config }, model };
}

export function validateApiKey(body: unknown): string {
  if (!isObj(body)) return fail('Request body must be a JSON object.');
  onlyKeys(body, ['apiKey'], 'request');
  const k = body['apiKey'];
  if (typeof k !== 'string') return fail('apiKey must be a string.');
  const key = k.trim();
  // Local sanity only: no format assumption about provider keys.
  if (key.length < LIMITS.apiKeyMin || key.length > LIMITS.apiKeyMax || [...key].some((ch) => ch.trim() === '' || ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) {
    return fail('apiKey has an invalid length or contains whitespace/control characters.');
  }
  return key;
}

export function validateSettingsPatch(body: unknown): Partial<UsageSettings> {
  if (!isObj(body)) return fail('Request body must be a JSON object.');
  onlyKeys(body, ['generationBudget', 'nonGenerationBudget', 'defaultMaxOutputTokens'], 'settings');
  const out: Partial<UsageSettings> = {};
  for (const k of ['generationBudget', 'nonGenerationBudget'] as const) {
    const v = body[k];
    if (v === undefined) continue;
    if (!isInt(v) || v < 0 || v > LIMITS.budgetMax) return fail(`${k} must be an integer in [0, ${LIMITS.budgetMax}].`);
    out[k] = v;
  }
  const d = body['defaultMaxOutputTokens'];
  if (d !== undefined) {
    if (!isInt(d) || d < 1 || d > 65_536) return fail('defaultMaxOutputTokens must be an integer in [1, 65536].');
    out.defaultMaxOutputTokens = d;
  }
  if (Object.keys(out).length === 0) return fail('No settings provided.');
  return out;
}

export function validateConfirm(body: unknown): void {
  if (!isObj(body) || body['confirm'] !== true || Object.keys(body).length !== 1) fail('Body must be exactly {"confirm": true}.');
}

export function validateKeyTest(body: unknown, registry: Registry): ModelInfo {
  if (body === undefined) return registry.models[0] as ModelInfo;
  if (!isObj(body)) return fail('Request body must be a JSON object.');
  onlyKeys(body, ['model'], 'request');
  if (body['model'] === undefined) return registry.models[0] as ModelInfo;
  const m = typeof body['model'] === 'string' ? registry.get(body['model']) : undefined;
  return m ?? fail('Unknown model.');
}

export function validateAnalyzeRequest(body: unknown, registry: Registry): { req: AnalyzeRequest; model: ModelInfo } {
  if (!isObj(body)) return fail('Request body must be a JSON object.');
  onlyKeys(body, ['requestId', 'prompt', 'model'], 'request');
  const requestId = validateRequestId(body['requestId']);
  const prompt = body['prompt'];
  if (typeof prompt !== 'string' || prompt.trim().length === 0) return fail('prompt must be a non-empty string.');
  if (prompt.length > LIMITS.analyzePromptChars) return fail(`prompt exceeds ${LIMITS.analyzePromptChars} characters.`);
  const model = typeof body['model'] === 'string' ? registry.get(body['model']) : undefined;
  if (!model) return fail('Unknown model.');
  return { req: { requestId, prompt, model: model.id }, model };
}
