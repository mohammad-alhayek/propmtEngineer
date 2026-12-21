import { readFileSync } from 'node:fs';
import { THINKING_LEVELS } from '@promptforge/shared';
import type { ModelInfo, ModelPricingEntry, ModelsInfo, ThinkingLevel } from '@promptforge/shared';

export interface Registry {
  lastVerified: string;
  pricingNote: string;
  apiVersion: string;
  models: ModelInfo[];
  get(id: string): ModelInfo | undefined;
  toPublic(): ModelsInfo;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function bad(msg: string): never {
  throw new Error(`models.json invalid: ${msg}`);
}

export function parseRegistry(raw: unknown): Registry {
  if (!isObj(raw)) bad('root must be an object');
  const lastVerified = raw['lastVerified'];
  if (typeof lastVerified !== 'string' || !DATE.test(lastVerified)) bad('lastVerified must be YYYY-MM-DD');
  if (typeof raw['pricingNote'] !== 'string') bad('pricingNote missing');
  const api = raw['api'];
  if (!isObj(api) || typeof api['apiVersion'] !== 'string') bad('api.apiVersion missing');
  const list = raw['models'];
  if (!Array.isArray(list) || list.length === 0) bad('models must be a non-empty array');

  const models: ModelInfo[] = [];
  for (const m of list) {
    if (!isObj(m)) bad('model must be an object');
    const id = m['id'];
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9.-]*$/.test(id)) bad('model id invalid');
    if (models.some((x) => x.id === id)) bad(`duplicate model ${id}`);
    if (typeof m['label'] !== 'string') bad(`${id}: label`);
    if (m['status'] !== 'stable') bad(`${id}: only stable models are allowed`);
    const limit = m['outputTokenLimit'];
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1) bad(`${id}: outputTokenLimit`);

    const t = m['thinking'];
    if (!isObj(t) || typeof t['supported'] !== 'boolean' || typeof t['canDisable'] !== 'boolean') bad(`${id}: thinking`);
    let levels: ThinkingLevel[] | null = null;
    if (t['levels'] !== null) {
      if (!Array.isArray(t['levels'])) bad(`${id}: thinking.levels`);
      levels = t['levels'].map((l) => {
        if (!(THINKING_LEVELS as readonly unknown[]).includes(l)) bad(`${id}: unknown thinking level`);
        return l as ThinkingLevel;
      });
    }
    const sampling = m['samplingIgnored'];
    if (sampling !== null && typeof sampling !== 'boolean') bad(`${id}: samplingIgnored`);

    const priceRaw = m['pricing'];
    if (!Array.isArray(priceRaw) || priceRaw.length === 0) bad(`${id}: pricing`);
    const pricing: ModelPricingEntry[] = priceRaw.map((p) => {
      if (!isObj(p)) bad(`${id}: pricing entry`);
      const from = p['effectiveFrom'];
      const through = p['effectiveThrough'];
      if (typeof from !== 'string' || !DATE.test(from)) bad(`${id}: effectiveFrom`);
      if (through !== undefined && (typeof through !== 'string' || !DATE.test(through))) bad(`${id}: effectiveThrough`);
      if (!isRate(p['inputPerM']) || !isRate(p['cachedInputPerM']) || !isRate(p['outputPerM'])) bad(`${id}: rates`);
      return {
        effectiveFrom: from,
        ...(through !== undefined ? { effectiveThrough: through as string } : {}),
        inputPerM: p['inputPerM'],
        cachedInputPerM: p['cachedInputPerM'],
        outputPerM: p['outputPerM'],
      };
    });
    if (m['outputPriceIncludesThinking'] !== true) bad(`${id}: outputPriceIncludesThinking must be verified true`);

    models.push({
      id,
      label: m['label'],
      status: 'stable',
      outputTokenLimit: limit,
      thinking: { supported: t['supported'], levels, canDisable: t['canDisable'] },
      samplingIgnored: sampling,
      pricing,
      recommended: m['recommended'] === true,
    });
  }
  return {
    lastVerified,
    pricingNote: raw['pricingNote'] as string,
    apiVersion: api['apiVersion'],
    models,
    get: (id) => models.find((x) => x.id === id),
    toPublic: () => ({ lastVerified, pricingNote: raw['pricingNote'] as string, models }),
  };
}

export function loadRegistry(path = new URL('../config/models.json', import.meta.url)): Registry {
  return parseRegistry(JSON.parse(readFileSync(path, 'utf8')));
}
