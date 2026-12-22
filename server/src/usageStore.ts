import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LIMITS } from '@promptforge/shared';
import type { Metrics, UsageCounters, UsageDay, UsageOperation, UsageSettings, UsageState, UsageSummary } from '@promptforge/shared';
import { AppError } from './errors.js';
import type { Logger } from './logger.js';

export type UsageKind = 'generation' | 'nonGeneration';
export type SettleStatus = 'success' | 'blocked' | 'failure' | 'ambiguous';

interface Pending {
  kind: UsageKind;
  operation: UsageOperation;
  date: string;
}
interface UsageData {
  version: 1;
  settings: UsageSettings;
  pending: Record<string, Pending>;
  days: Record<string, UsageDay>;
}

export const DEFAULT_SETTINGS: UsageSettings = { generationBudget: 30, nonGenerationBudget: 5, defaultMaxOutputTokens: 1024 };
// Defaults before Phase 2 close-out. A stored settings triple that still equals this exactly was never
// edited, so it is moved to the current defaults; any other stored value is an intentional choice and is kept.
const PREVIOUS_DEFAULTS: UsageSettings = { generationBudget: 30, nonGenerationBudget: 20, defaultMaxOutputTokens: 2048 };
const KEEP_DAYS = 31;
const OPERATIONS: UsageOperation[] = ['generate', 'analyze', 'projectGenerate', 'memorySummarize', 'compare', 'enhance', 'evaluate', 'keyTest'];

const zeroCounters = (): UsageCounters => ({ requests: 0, success: 0, failure: 0, blocked: 0, ambiguous: 0, unresolved: 0 });
const emptyDay = (date: string): UsageDay => ({
  date,
  generation: zeroCounters(),
  nonGeneration: zeroCounters(),
  tokens: { prompt: 0, output: 0, thinking: 0, cached: 0, total: 0 },
  estimatedCostUsd: 0,
  missingMetrics: { prompt: 0, output: 0, thinking: 0, cached: 0, total: 0, cost: 0 },
  byOperation: {},
});

// ---- Hand-written file validation. Anything unexpected means the file is corrupt. ----
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nn = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const ni = (v: unknown): v is number => nn(v) && Number.isInteger(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validCounters(c: unknown): c is UsageCounters {
  return isObj(c) && (['requests', 'success', 'failure', 'blocked', 'ambiguous', 'unresolved'] as const).every((k) => ni(c[k]));
}
function validDay(d: unknown, date: string): d is UsageDay {
  if (!isObj(d) || d['date'] !== date || !validCounters(d['generation']) || !validCounters(d['nonGeneration'])) return false;
  const t = d['tokens'];
  const m = d['missingMetrics'];
  if (!isObj(t) || !(['prompt', 'output', 'thinking', 'cached', 'total'] as const).every((k) => ni(t[k]))) return false;
  if (!isObj(m) || !(['prompt', 'output', 'thinking', 'cached', 'total', 'cost'] as const).every((k) => ni(m[k]))) return false;
  if (!nn(d['estimatedCostUsd']) || !isObj(d['byOperation'])) return false;
  return Object.entries(d['byOperation']).every(
    ([op, v]) => (OPERATIONS as string[]).includes(op) && isObj(v) && (['requests', 'success', 'failure', 'blocked', 'ambiguous'] as const).every((k) => ni(v[k])),
  );
}
function parseUsageFile(raw: unknown): UsageData | null {
  if (!isObj(raw) || raw['version'] !== 1) return null;
  const s = raw['settings'];
  if (
    !isObj(s) ||
    !ni(s['generationBudget']) || s['generationBudget'] > LIMITS.budgetMax ||
    !ni(s['nonGenerationBudget']) || s['nonGenerationBudget'] > LIMITS.budgetMax ||
    !ni(s['defaultMaxOutputTokens']) || s['defaultMaxOutputTokens'] < 1 || s['defaultMaxOutputTokens'] > 65_536
  ) return null;
  const p = raw['pending'];
  const d = raw['days'];
  if (!isObj(p) || !isObj(d)) return null;
  for (const [id, v] of Object.entries(p)) {
    if (!isObj(v) || (v['kind'] !== 'generation' && v['kind'] !== 'nonGeneration') || !(OPERATIONS as unknown[]).includes(v['operation']) || typeof v['date'] !== 'string' || !DATE.test(v['date']) || id.length > 80) return null;
  }
  for (const [date, v] of Object.entries(d)) if (!DATE.test(date) || !validDay(v, date)) return null;
  return raw as unknown as UsageData;
}

export interface UsageStoreOptions {
  dir: string;
  now?: () => Date;
  logger: Logger;
  newId?: () => string;
}

const localDate = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export class UsageStore {
  #data: UsageData = { version: 1, settings: { ...DEFAULT_SETTINGS }, pending: {}, days: {} };
  #state: UsageState = 'ok';
  #chain: Promise<unknown> = Promise.resolve();
  #seq = 0;
  readonly #file: string;
  readonly #marker: string;
  readonly #now: () => Date;
  readonly #log: Logger;
  readonly #newId: () => string;

  private constructor(private readonly opts: UsageStoreOptions) {
    this.#file = join(opts.dir, 'usage.json');
    this.#marker = join(opts.dir, 'usage.blocked');
    this.#now = opts.now ?? (() => new Date());
    this.#log = opts.logger;
    this.#newId = opts.newId ?? (() => `r${Date.now().toString(36)}-${++this.#seq}`);
  }

  static async open(opts: UsageStoreOptions): Promise<UsageStore> {
    const s = new UsageStore(opts);
    await s.#load();
    return s;
  }

  get state(): UsageState {
    return this.#state;
  }
  get pendingCount(): number {
    return Object.keys(this.#data.pending).length;
  }
  get settings(): UsageSettings {
    return { ...this.#data.settings };
  }

  // Serialise every mutation: reservation checks and writes cannot interleave.
  #exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#chain.then(fn, fn);
    this.#chain = run.catch(() => undefined);
    return run;
  }

  async #exists(path: string): Promise<boolean> {
    try {
      await readFile(path);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw e;
    }
  }

  async #load(): Promise<void> {
    try {
      await mkdir(this.opts.dir, { recursive: true });
      const marked = await this.#exists(this.#marker);
      let text: string | null = null;
      try {
        text = await readFile(this.#file, 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
      if (marked) {
        this.#state = 'blocked';
        this.#log.event('usage store blocked (marker present)');
        return;
      }
      if (text === null) return; // fresh install
      let parsed: UsageData | null = null;
      try {
        parsed = parseUsageFile(JSON.parse(text));
      } catch {
        parsed = null;
      }
      if (!parsed) {
        await this.#quarantine();
        return;
      }
      this.#data = parsed;
      const st = this.#data.settings;
      const untouched = (Object.keys(PREVIOUS_DEFAULTS) as (keyof UsageSettings)[]).every((k) => st[k] === PREVIOUS_DEFAULTS[k]);
      let reconcile = false;
      if (untouched) {
        this.#data.settings = { ...DEFAULT_SETTINGS };
        reconcile = true;
      }
      // Unresolved reservations from a previous run stay counted as used.
      for (const p of Object.values(this.#data.pending)) {
        const day = this.#dayFor(p.date);
        day[p.kind].unresolved++;
      }
      if (this.pendingCount > 0 || reconcile) {
        this.#data.pending = {};
        await this.#persist();
      }
    } catch {
      this.#state = 'degraded';
      this.#log.event('usage store degraded (file unreadable)');
    }
  }

  async #quarantine(): Promise<void> {
    try {
      await copyFile(this.#file, `${this.#file}.corrupt-${this.#now().getTime()}`);
    } catch {
      /* the marker is what blocks AI use; a failed backup must not hide the block */
    }
    await writeFile(this.#marker, 'blocked\n', 'utf8');
    this.#state = 'blocked';
    this.#log.event('usage file corrupt: backed up, AI blocked until reset');
  }

  async #persist(): Promise<void> {
    const days = Object.keys(this.#data.days).sort();
    for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete this.#data.days[d];
    const tmp = `${this.#file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.#data), 'utf8');
    await rename(tmp, this.#file);
  }

  #dayFor(date: string): UsageDay {
    return (this.#data.days[date] ??= emptyDay(date));
  }

  #assertUsable(): void {
    if (this.#state === 'blocked') throw new AppError('USAGE_FILE_CORRUPT', 'The usage file was corrupt and has been backed up. AI use is blocked until you reset usage tracking.');
    if (this.#state === 'degraded') throw new AppError('USAGE_UNRELIABLE', 'Usage tracking is unreliable. AI use is blocked until you reset usage tracking.');
  }

  // Reserve first, persist, only then may a provider call happen. A reservation counts as used.
  reserve(kind: UsageKind, operation: UsageOperation): Promise<string> {
    return this.#exclusive(async () => {
      this.#assertUsable();
      const date = localDate(this.#now());
      const day = this.#dayFor(date);
      const budget = kind === 'generation' ? this.#data.settings.generationBudget : this.#data.settings.nonGenerationBudget;
      if (day[kind].requests + 1 > budget) {
        throw new AppError('BUDGET_EXCEEDED', `Daily ${kind === 'generation' ? 'generation' : 'non-generation'} budget (${budget}) reached.`);
      }
      const snapshot = structuredClone(this.#data);
      const id = this.#newId();
      day[kind].requests++;
      const op = (day.byOperation[operation] ??= { requests: 0, success: 0, failure: 0, blocked: 0, ambiguous: 0 });
      op.requests++;
      this.#data.pending[id] = { kind, operation, date };
      try {
        await this.#persist();
      } catch {
        this.#data = snapshot; // nothing was sent, so nothing is spent
        this.#state = 'degraded';
        this.#log.event('usage persist failed: degraded');
        throw new AppError('USAGE_UNRELIABLE', 'Usage tracking could not be saved. AI use is blocked until you reset usage tracking.');
      }
      return id;
    });
  }

  // Once-only: a second settle/refund of the same reservation is a no-op returning false.
  settle(id: string, status: SettleStatus, metrics?: Metrics): Promise<boolean> {
    return this.#exclusive(async () => {
      const p = this.#data.pending[id];
      if (!p) return false;
      delete this.#data.pending[id];
      const day = this.#dayFor(p.date);
      const c = day[p.kind];
      const op = (day.byOperation[p.operation] ??= { requests: 0, success: 0, failure: 0, blocked: 0, ambiguous: 0 });
      c[status]++;
      op[status]++;
      if (metrics && (status === 'success' || status === 'blocked')) {
        const pairs = [
          ['prompt', metrics.promptTokens],
          ['output', metrics.outputTokens],
          ['thinking', metrics.thinkingTokens],
          ['cached', metrics.cachedTokens],
          ['total', metrics.totalTokens],
        ] as const;
        for (const [k, v] of pairs) {
          if (v === null) day.missingMetrics[k]++;
          else day.tokens[k] += v;
        }
        if (metrics.estimatedCostUsd === null) day.missingMetrics.cost++;
        else day.estimatedCostUsd += metrics.estimatedCostUsd;
      }
      await this.#persistOrDegrade();
      return true;
    });
  }

  // Only for requests confirmed never to have been sent.
  refund(id: string): Promise<boolean> {
    return this.#exclusive(async () => {
      const p = this.#data.pending[id];
      if (!p) return false;
      delete this.#data.pending[id];
      const day = this.#dayFor(p.date);
      day[p.kind].requests--;
      const op = day.byOperation[p.operation];
      if (op) op.requests--;
      await this.#persistOrDegrade();
      return true;
    });
  }

  async #persistOrDegrade(): Promise<void> {
    if (this.#state !== 'ok') return; // file is already untrusted; reset rewrites it
    try {
      await this.#persist();
    } catch {
      this.#state = 'degraded';
      this.#log.event('usage persist failed: degraded');
    }
  }

  updateSettings(patch: Partial<UsageSettings>): Promise<UsageSettings> {
    return this.#exclusive(async () => {
      this.#assertUsable();
      const snapshot = structuredClone(this.#data);
      this.#data.settings = { ...this.#data.settings, ...patch };
      try {
        await this.#persist();
      } catch {
        this.#data = snapshot;
        this.#state = 'degraded';
        throw new AppError('USAGE_UNRELIABLE', 'Usage tracking could not be saved. AI use is blocked until you reset usage tracking.');
      }
      return { ...this.#data.settings };
    });
  }

  // The only way out of 'blocked' or 'degraded'. Never allowed with requests in flight.
  reset(): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#state === 'ok') throw new AppError('INVALID_INPUT', 'Usage tracking is healthy; reset is only available when it is blocked or unreliable.');
      if (this.pendingCount > 0) throw new AppError('BUSY', 'Requests are still in flight; try again when they finish.');
      const fresh: UsageData = { version: 1, settings: { ...this.#data.settings }, pending: {}, days: {} };
      try {
        await copyFile(this.#file, `${this.#file}.reset-${this.#now().getTime()}`).catch((e: NodeJS.ErrnoException) => {
          if (e.code !== 'ENOENT') throw e;
        });
        this.#data = fresh;
        await this.#persist();
        await unlink(this.#marker).catch((e: NodeJS.ErrnoException) => {
          if (e.code !== 'ENOENT') throw e;
        });
      } catch {
        this.#state = 'degraded';
        throw new AppError('USAGE_UNRELIABLE', 'Usage tracking could not be reset. Check the server/data folder permissions.');
      }
      this.#state = 'ok';
      this.#log.event('usage reset');
    });
  }

  summary(inFlight: number, orphans: number): UsageSummary {
    const today = structuredClone(this.#data.days[localDate(this.#now())] ?? emptyDay(localDate(this.#now())));
    const s = this.#data.settings;
    return {
      state: this.#state,
      settings: { ...s },
      today,
      remaining: {
        generation: Math.max(0, s.generationBudget - today.generation.requests),
        nonGeneration: Math.max(0, s.nonGenerationBudget - today.nonGeneration.requests),
      },
      inFlight,
      orphans,
      history: Object.keys(this.#data.days).sort().map((d) => structuredClone(this.#data.days[d] as UsageDay)),
      costIsEstimate: true,
    };
  }
}
