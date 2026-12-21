import { describe, expect, it } from 'vitest';
import { buildMetrics, estimateCost, priceFor } from '../src/cost.js';
import { loadRegistry, parseRegistry } from '../src/models.js';
import { ValidationError, validateGenerateRequest } from '../src/validate.js';
import { genBody, MODEL } from './helpers.js';

const reg = loadRegistry();
const flash38 = reg.get('gemini-3.8-flash')!;
const lite = reg.get(MODEL)!;

describe('models.json', () => {
  it('loads the four approved stable models only', () => {
    expect(reg.models.map((m) => m.id).sort()).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash']);
    expect(reg.models.every((m) => m.status === 'stable')).toBe(true);
    expect(reg.apiVersion).toBe('v1beta');
  });
  it('only 3.8 Flash has verified thinking levels', () => {
    expect(flash38.thinking.levels).toEqual(['low', 'medium', 'high']);
    for (const m of reg.models.filter((x) => x.id !== 'gemini-3.8-flash')) expect(m.thinking.levels).toBeNull();
  });
  it('rejects a malformed registry', () => {
    expect(() => parseRegistry({})).toThrow(/invalid/);
    expect(() => parseRegistry({ lastVerified: '2026-01-01', pricingNote: '', api: { apiVersion: 'v1beta' }, models: [{ id: 'x', label: 'x', status: 'preview' }] })).toThrow(/stable/);
  });
});

describe('validators', () => {
  const run = (over: Record<string, unknown>) => validateGenerateRequest(genBody(over), reg);
  it('accepts a valid request and trims an empty system prompt', () => {
    const { req } = validateGenerateRequest(genBody({ input: { userPrompt: 'hi', systemPrompt: '  ' } }), reg);
    expect(req.input).toEqual({ userPrompt: 'hi' });
  });
  it.each([
    ['unknown model', { config: { ...genBody().config, model: 'gemini-9' } }],
    ['temperature out of range', { config: { ...genBody().config, temperature: 2.5 } }],
    ['topP out of range', { config: { ...genBody().config, topP: 1.5 } }],
    ['maxOutputTokens above model limit', { config: { ...genBody().config, maxOutputTokens: 70000 } }],
    ['non-integer tokens', { config: { ...genBody().config, maxOutputTokens: 1.5 } }],
    ['empty prompt', { input: { userPrompt: '   ' } }],
    ['oversize user prompt', { input: { userPrompt: 'x'.repeat(50_001) } }],
    ['oversize system prompt', { input: { userPrompt: 'a', systemPrompt: 'x'.repeat(20_001) } }],
    ['unknown field', { extra: 1 }],
    ['bad requestId', { requestId: 'short' }],
  ])('rejects %s', (_n, over) => {
    expect(() => run(over)).toThrow(ValidationError);
  });
  it('thinking: level only where verified; budget never; unknown level rejected', () => {
    const cfg = (model: string, thinking: unknown) => ({ config: { ...genBody().config, model, thinking } });
    expect(() => run(cfg('gemini-3.8-flash', { mode: 'level', level: 'high' }))).not.toThrow();
    expect(() => run(cfg('gemini-3.8-flash', { mode: 'level', level: 'minimal' }))).toThrow(/not supported/);
    expect(() => run(cfg('gemini-3.6-flash', { mode: 'level', level: 'low' }))).toThrow(/not available/);
    expect(() => run(cfg('gemini-3.8-flash', { mode: 'budget', budgetTokens: 100 }))).toThrow(/budget/i);
    expect(() => run(cfg('gemini-3.8-flash', { mode: 'level', level: 'turbo' }))).toThrow(ValidationError);
    expect(() => run(cfg(MODEL, { mode: 'off' }))).not.toThrow();
  });
});

describe('cost', () => {
  const at = new Date('2026-12-21T12:00:00Z');
  it('applies (prompt-cached)*in + cached*cachedRate + (output+thinking)*out', () => {
    // lite: in 0.25, cached 0.025, out 1.5 per 1M
    const c = estimateCost(lite, { promptTokens: 1_000_000, cachedTokens: 400_000, outputTokens: 100_000, thinkingTokens: 50_000 }, at)!;
    expect(c).toBeCloseTo(0.6 * 0.25 + 0.4 * 0.025 + 0.15 * 1.5, 10);
  });
  it('is null (never 0) when any input is missing or inconsistent', () => {
    const full = { promptTokens: 10, cachedTokens: 0, outputTokens: 5, thinkingTokens: 0 };
    for (const k of Object.keys(full) as (keyof typeof full)[]) expect(estimateCost(lite, { ...full, [k]: null }, at)).toBeNull();
    expect(estimateCost(lite, { ...full, cachedTokens: 11 }, at)).toBeNull();
  });
  it('buildMetrics does not zero-fill absent usage and never sums the total', () => {
    const m = buildMetrics(lite, { promptTokenCount: 10, candidatesTokenCount: 5 }, 12.4, at);
    expect(m).toMatchObject({ promptTokens: 10, outputTokens: 5, thinkingTokens: null, cachedTokens: null, totalTokens: null, estimatedCostUsd: null, latencyMs: 12, costIsEstimate: true });
    expect(buildMetrics(lite, undefined, 1, at).promptTokens).toBeNull();
  });
  it('rejects negative / fractional / non-number token fields as unavailable', () => {
    const m = buildMetrics(lite, { promptTokenCount: -1, candidatesTokenCount: 1.5, thoughtsTokenCount: Number.NaN }, 1, at);
    expect([m.promptTokens, m.outputTokens, m.thinkingTokens]).toEqual([null, null, null]);
  });
  it('selects dated pricing by UTC date', () => {
    expect(priceFor(flash38, new Date('2026-12-31T23:59:59Z'))?.inputPerM).toBe(0.75);
    expect(priceFor(flash38, new Date('2027-01-01T00:00:00Z'))?.inputPerM).toBe(1.5);
  });
});
