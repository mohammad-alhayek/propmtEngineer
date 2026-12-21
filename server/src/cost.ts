import type { Metrics, ModelInfo, ModelPricingEntry } from '@promptforge/shared';

// Raw provider usage. Absent fields stay `undefined`/null: nothing is zero-filled.
export interface RawUsage {
  promptTokenCount?: number | null;
  cachedContentTokenCount?: number | null;
  candidatesTokenCount?: number | null;
  thoughtsTokenCount?: number | null;
  totalTokenCount?: number | null;
}

const tokens = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;

// Pricing is selected by UTC calendar date (Google states no time zone for dated changes).
export function priceFor(model: ModelInfo, at: Date): ModelPricingEntry | null {
  const day = at.toISOString().slice(0, 10);
  return model.pricing.find((p) => day >= p.effectiveFrom && (p.effectiveThrough === undefined || day <= p.effectiveThrough)) ?? null;
}

// Cost = (prompt - cached)*in + cached*cachedRate + (output + thinking)*out.
// Semantics (class A, generateContent reference): promptTokenCount includes cached tokens;
// the documented examples report thoughts separately from candidatesTokenCount; output
// pricing includes thinking. Strict: if ANY input is unavailable the cost is null (never 0).
export function estimateCost(model: ModelInfo, m: Pick<Metrics, 'promptTokens' | 'outputTokens' | 'thinkingTokens' | 'cachedTokens'>, at: Date): number | null {
  const { promptTokens: p, outputTokens: o, thinkingTokens: t, cachedTokens: c } = m;
  if (p === null || o === null || t === null || c === null) return null;
  if (c > p) return null; // cached is a subset of prompt; anything else is inconsistent
  const price = priceFor(model, at);
  if (!price) return null;
  return ((p - c) * price.inputPerM + c * price.cachedInputPerM + (o + t) * price.outputPerM) / 1_000_000;
}

export function buildMetrics(model: ModelInfo, usage: RawUsage | undefined, latencyMs: number, at: Date): Metrics {
  const base = {
    promptTokens: tokens(usage?.promptTokenCount),
    outputTokens: tokens(usage?.candidatesTokenCount),
    thinkingTokens: tokens(usage?.thoughtsTokenCount),
    cachedTokens: tokens(usage?.cachedContentTokenCount),
  };
  return {
    latencyMs: Math.round(latencyMs),
    ...base,
    totalTokens: tokens(usage?.totalTokenCount), // provider-reported only, never summed locally
    estimatedCostUsd: estimateCost(model, base, at),
    costIsEstimate: true,
  };
}
