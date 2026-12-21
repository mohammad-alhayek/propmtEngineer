import { randomUUID } from 'node:crypto';
import type { ErrorCode, GenerateResult, GenerationOutcome, KeyTestResult, UsageSummary } from '@promptforge/shared';
import { buildMetrics } from './cost.js';
import { AppError } from './errors.js';
import { IdempotencyCache, fingerprint } from './idempotency.js';
import type { StoredOutcome } from './idempotency.js';
import { NotSentError, ProviderFailure } from './gateway.js';
import type { Gateway, RawGeneration } from './gateway.js';
import type { KeyStore } from './keyStore.js';
import type { Registry } from './models.js';
import type { SettleStatus, UsageStore } from './usageStore.js';
import { ValidationError, validateGenerateRequest, validateKeyTest } from './validate.js';

export const MAX_ORPHANS = 2;
export const DEFAULT_DEADLINE_MS = 60_000;

export interface OrchestratorDeps {
  registry: Registry;
  keys: KeyStore;
  usage: UsageStore;
  gateway: Gateway;
  idempotency?: IdempotencyCache<GenerateResult>;
  deadlineMs?: number;
  maxOrphans?: number;
  now?: () => Date;
}

type Raced<T> = { kind: 'ok'; value: T } | { kind: 'error'; error: unknown } | { kind: 'timeout' };

// Finish reasons that mean the output was withheld rather than cut short.
const WITHHELD = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']);

export function classifyOutcome(raw: RawGeneration): GenerationOutcome {
  if (raw.blockReason !== null) return 'blocked';
  const empty = raw.text.trim() === '';
  if (raw.finishReason !== null && WITHHELD.has(raw.finishReason)) return empty ? 'blocked' : 'incomplete';
  if (raw.finishReason === 'MAX_TOKENS') return 'truncated';
  if (raw.finishReason === 'STOP' && !empty) return 'completed';
  return 'incomplete';
}

export class Orchestrator {
  readonly idempotency: IdempotencyCache<GenerateResult>;
  readonly #locks = new Map<string, string>(); // operation -> owner token
  readonly #orphans = new Set<string>();
  readonly #deadlineMs: number;
  readonly #maxOrphans: number;
  readonly #now: () => Date;

  constructor(private readonly d: OrchestratorDeps) {
    this.idempotency = d.idempotency ?? new IdempotencyCache<GenerateResult>();
    this.#deadlineMs = d.deadlineMs ?? DEFAULT_DEADLINE_MS;
    this.#maxOrphans = d.maxOrphans ?? MAX_ORPHANS;
    this.#now = d.now ?? (() => new Date());
  }

  get inFlight(): number {
    return this.#locks.size;
  }
  get orphans(): number {
    return this.#orphans.size;
  }

  usageSummary(): UsageSummary {
    return this.d.usage.summary(this.inFlight, this.orphans);
  }

  // Token-owned lock: only the holder's token can release it.
  #acquire(op: string): string | null {
    if (this.#locks.has(op)) return null;
    const token = randomUUID();
    this.#locks.set(op, token);
    return token;
  }
  #release(op: string, token: string): void {
    if (this.#locks.get(op) === token) this.#locks.delete(op);
  }

  // Application-level deadline. The SDK timeout and AbortSignal are only requests: a local timer
  // expiring does NOT prove the provider stopped. A late call is tracked as an orphan until its
  // promise actually settles, and no claim is made about remote work.
  async #race<T>(run: (signal: AbortSignal) => Promise<T>): Promise<Raced<T>> {
    const ac = new AbortController();
    const p = Promise.resolve().then(() => run(ac.signal)); // a synchronous throw becomes a rejection
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<Raced<T>>((res) => {
      timer = setTimeout(() => res({ kind: 'timeout' }), this.#deadlineMs);
    });
    const done: Promise<Raced<T>> = p.then(
      (value) => ({ kind: 'ok', value }),
      (error: unknown) => ({ kind: 'error', error }),
    );
    const winner = await Promise.race([done, timeout]);
    clearTimeout(timer);
    if (winner.kind === 'timeout') {
      const id = randomUUID();
      this.#orphans.add(id);
      void done.then(() => this.#orphans.delete(id));
      ac.abort();
    }
    return winner;
  }

  #checkOrphans(): void {
    if (this.#orphans.size >= this.#maxOrphans) {
      throw new AppError('BUSY', 'Earlier provider requests have not confirmed completion. Wait before sending another.');
    }
  }

  async generate(body: unknown): Promise<GenerateResult> {
    let parsed: ReturnType<typeof validateGenerateRequest>;
    try {
      parsed = validateGenerateRequest(body, this.d.registry);
    } catch (e) {
      if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
      throw e;
    }
    const { req, model } = parsed;
    const apiKey = this.d.keys.reveal();
    if (apiKey === null) throw new AppError('NO_KEY', 'No API key is set.');

    const scope = IdempotencyCache.scope('generate', this.d.keys.generation, req.requestId);
    const begin = this.idempotency.begin(scope, fingerprint({ i: req.input, c: req.config }));
    if (begin.kind === 'conflict') throw new AppError('IDEMPOTENCY_CONFLICT', 'This requestId was already used with different content.');
    if (begin.kind === 'inflight') throw new AppError('BUSY', 'This request is already running.');
    if (begin.kind === 'replay') return this.#replay(begin.outcome);

    const token = this.#acquire('generate');
    if (!token) {
      this.idempotency.abandon(scope);
      throw new AppError('BUSY', 'Another generation is already running.');
    }
    let reservation: string;
    try {
      this.#checkOrphans();
      reservation = await this.d.usage.reserve('generation', 'generate'); // persisted before any provider call
    } catch (e) {
      this.idempotency.abandon(scope);
      this.#release('generate', token);
      throw e;
    }

    // From here the provider may have been reached: every exit settles the reservation exactly once.
    let outcome: StoredOutcome<GenerateResult>;
    try {
      outcome = await this.#execute(req, model, apiKey, reservation);
    } catch {
      // Unexpected local failure after the reservation: keep it counted, settle once, never leave the entry in flight.
      await this.d.usage.settle(reservation, 'ambiguous');
      outcome = this.#failure('INTERNAL', 'Unexpected server error.');
    } finally {
      this.#release('generate', token);
    }
    if (outcome.ok === false && outcome.code === 'BUSY') {
      this.idempotency.abandon(scope);
    } else {
      this.idempotency.complete(scope, outcome);
    }
    return this.#replayOrThrow(outcome, false);
  }

  async #execute(req: ReturnType<typeof validateGenerateRequest>['req'], model: ReturnType<typeof validateGenerateRequest>['model'], apiKey: string, reservation: string): Promise<StoredOutcome<GenerateResult>> {
    const sampling = model.samplingIgnored !== true;
    const level = req.config.thinking?.mode === 'level' ? req.config.thinking.level : null;
    const started = performance.now();
    const raced = await this.#race((signal) =>
      this.d.gateway.generate({
        apiKey,
        model: req.config.model,
        ...(req.input.systemPrompt ? { systemPrompt: req.input.systemPrompt } : {}),
        userPrompt: req.input.userPrompt,
        temperature: sampling ? req.config.temperature : null,
        topP: sampling ? req.config.topP : null,
        maxOutputTokens: req.config.maxOutputTokens,
        thinkingLevel: level,
        signal,
      }),
    );
    const latency = performance.now() - started;

    if (raced.kind === 'timeout') {
      await this.d.usage.settle(reservation, 'ambiguous');
      return this.#failure('PROVIDER_TIMEOUT', `No answer within ${Math.round(this.#deadlineMs / 1000)} s. The request may still be processed by the provider and is counted against your budget.`);
    }
    if (raced.kind === 'error') {
      return this.#settleError(reservation, raced.error);
    }
    const raw = raced.value;
    const outcome = classifyOutcome(raw);
    const metrics = buildMetrics(model, raw.usage, latency, this.#now());
    await this.d.usage.settle(reservation, outcome === 'blocked' ? 'blocked' : 'success', metrics);
    return {
      ok: true,
      data: {
        requestId: req.requestId,
        outcome,
        responseText: raw.text,
        finishReason: raw.finishReason,
        blockReason: raw.blockReason,
        metrics,
        appliedConfig: {
          model: req.config.model,
          temperature: sampling ? req.config.temperature : null,
          topP: sampling ? req.config.topP : null,
          maxOutputTokens: req.config.maxOutputTokens,
          thinking: req.config.thinking ?? { mode: 'off' },
        },
        replayed: false,
      },
    };
  }

  async #settleError(reservation: string, error: unknown): Promise<StoredOutcome<never>> {
    if (error instanceof NotSentError) {
      await this.d.usage.refund(reservation); // confirmed never sent
      return { ok: false, code: 'BUSY', message: 'The request could not be started.' };
    }
    // A reported HTTP status means the provider answered; anything else is ambiguous.
    const known = error instanceof ProviderFailure && error.status !== null;
    const status: SettleStatus = known ? 'failure' : 'ambiguous';
    await this.d.usage.settle(reservation, status);
    return this.#failure('PROVIDER_ERROR', error instanceof ProviderFailure ? error.message : 'The provider request failed.');
  }

  #failure(code: ErrorCode, message: string): StoredOutcome<never> {
    return { ok: false, code, message };
  }

  #replay(outcome: StoredOutcome<GenerateResult>): GenerateResult {
    return this.#replayOrThrow(outcome, true);
  }
  #replayOrThrow(outcome: StoredOutcome<GenerateResult>, replayed: boolean): GenerateResult {
    if (outcome.ok) return { ...outcome.data, replayed };
    throw new AppError(outcome.code, outcome.message);
  }

  // Non-generation connectivity check (model metadata lookup). Own budget, own lock, no idempotency.
  async keyTest(body: unknown): Promise<KeyTestResult> {
    let model;
    try {
      model = validateKeyTest(body, this.d.registry);
    } catch (e) {
      if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
      throw e;
    }
    const apiKey = this.d.keys.reveal();
    if (apiKey === null) throw new AppError('NO_KEY', 'No API key is set.');
    const token = this.#acquire('keyTest');
    if (!token) throw new AppError('BUSY', 'A connection test is already running.');
    try {
      this.#checkOrphans();
      const reservation = await this.d.usage.reserve('nonGeneration', 'keyTest');
      const raced = await this.#race((signal) => this.d.gateway.checkKey({ apiKey, model: model.id, signal }));
      if (raced.kind === 'ok') {
        await this.d.usage.settle(reservation, 'success');
        return { reachable: true, model: model.id };
      }
      if (raced.kind === 'timeout') {
        await this.d.usage.settle(reservation, 'ambiguous');
        throw new AppError('PROVIDER_TIMEOUT', 'The connection test timed out. It may still be processed by the provider and is counted against your budget.');
      }
      const out = await this.#settleError(reservation, raced.error);
      throw new AppError(out.ok ? 'PROVIDER_ERROR' : out.code === 'BUSY' ? 'PROVIDER_ERROR' : out.code, out.ok ? 'failed' : out.message);
    } finally {
      this.#release('keyTest', token);
    }
  }

  async resetUsage(): Promise<void> {
    await this.d.usage.reset();
  }
}
