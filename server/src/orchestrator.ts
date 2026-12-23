import { randomUUID } from 'node:crypto';
import { computeOverallScore } from '@promptforge/shared';
import type { CompareAssessment, CompareEvaluationResult, CompareRunResult, SideRun, AnalysisResult, AnalyzeRequest, ErrorCode, ProviderReason, GenerateResult, GenerationOutcome, KeyTestResult, MemoryProposal, ModelInfo, ProjectGenerateResult, SummarizeMemoryResult, UsageOperation, UsageSummary } from '@promptforge/shared';
import { ANALYSIS_MAX_OUTPUT_TOKENS, ANALYSIS_TEMPERATURE, ANALYZER_SYSTEM_INSTRUCTION, AnalysisFormatError, buildAnalysisUserTurn, parseAnalysis } from './analysis.js';
import { buildMetrics } from './cost.js';
import { COMPARE_MAX_OUTPUT_TOKENS, COMPARE_SYSTEM_INSTRUCTION, COMPARE_TEMPERATURE, buildCompareUserTurn, parseCompareAssessment, validateCompareEvaluation, validateCompareRun } from './comparison.js';
import { AppError } from './errors.js';
import { IdempotencyCache, fingerprint } from './idempotency.js';
import type { StoredOutcome } from './idempotency.js';
import { NotSentError, ProviderFailure } from './gateway.js';
import type { Gateway, RawGeneration } from './gateway.js';
import type { KeyStore } from './keyStore.js';
import type { Registry } from './models.js';
import type { SettleStatus, UsageStore } from './usageStore.js';
import { GENERATION_MAX_OUTPUT_TOKENS, GENERATION_TEMPERATURE, MEMORY_SYSTEM_INSTRUCTION, PROJECT_SYSTEM_INSTRUCTION, parseGeneratedPrompt, parseMemoryProposal } from './projects/generation.js';
import { MEMORY_INTRO, assemble, buildContext } from './projects/context.js';
import type { Section } from './projects/context.js';
import type { ProjectStore } from './projects/store.js';
import { validateGenerateProject, validateSummarize } from './projects/validate.js';
import { ValidationError, validateAnalyzeRequest, validateGenerateRequest, validateKeyTest } from './validate.js';

export const MAX_ORPHANS = 2;
export const DEFAULT_DEADLINE_MS = 60_000;
// A metadata lookup is small: do not leave the user waiting as long as for a generation.
export const KEY_TEST_DEADLINE_MS = 15_000;

export interface OrchestratorDeps {
  registry: Registry;
  keys: KeyStore;
  usage: UsageStore;
  gateway: Gateway;
  idempotency?: IdempotencyCache<AnyResult>;
  projects?: ProjectStore;
  deadlineMs?: number;
  maxOrphans?: number;
  now?: () => Date;
}

type AnyResult = GenerateResult | AnalysisResult | CompareEvaluationResult | CompareRunResult | ProjectGenerateResult | SummarizeMemoryResult;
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
  readonly idempotency: IdempotencyCache<AnyResult>;
  readonly #locks = new Map<string, string>(); // operation -> owner token
  readonly #orphans = new Set<string>();
  readonly #deadlineMs: number;
  readonly #maxOrphans: number;
  readonly #now: () => Date;

  constructor(private readonly d: OrchestratorDeps) {
    this.idempotency = d.idempotency ?? new IdempotencyCache<AnyResult>();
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
  async #race<T>(run: (signal: AbortSignal) => Promise<T>, deadlineMs = this.#deadlineMs): Promise<Raced<T>> {
    const ac = new AbortController();
    const p = Promise.resolve().then(() => run(ac.signal)); // a synchronous throw becomes a rejection
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<Raced<T>>((res) => {
      timer = setTimeout(() => res({ kind: 'timeout' }), deadlineMs);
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

    return this.#gated('generate', req.requestId, fingerprint({ i: req.input, c: req.config }), (reservation) => this.#execute(req, model, apiKey, reservation)) as Promise<GenerateResult>;
  }

  // Shared by every external generation: idempotency, one-at-a-time lock, orphan cap, persisted
  // reservation, exactly-once settlement. `execute` owns the provider call and settles its own outcome.
  async #gated(operation: UsageOperation, requestId: string, fp: string, execute: (reservation: string) => Promise<StoredOutcome<AnyResult>>): Promise<AnyResult> {
    const scope = IdempotencyCache.scope(operation, this.d.keys.generation, requestId);
    const begin = this.idempotency.begin(scope, fp);
    if (begin.kind === 'conflict') throw new AppError('IDEMPOTENCY_CONFLICT', 'This requestId was already used with different content.');
    if (begin.kind === 'inflight') throw new AppError('BUSY', 'This request is already running.');
    if (begin.kind === 'replay') return this.#replayOrThrow(begin.outcome, true);

    const token = this.#acquire('generate'); // one external generation at a time, whatever its kind
    if (!token) {
      this.idempotency.abandon(scope);
      throw new AppError('BUSY', 'Another generation or analysis is already running.');
    }
    let reservation: string;
    try {
      this.#checkOrphans();
      reservation = await this.d.usage.reserve('generation', operation); // persisted before any provider call
    } catch (e) {
      this.idempotency.abandon(scope);
      this.#release('generate', token);
      throw e;
    }

    // From here the provider may have been reached: every exit settles the reservation exactly once.
    let outcome: StoredOutcome<AnyResult>;
    try {
      outcome = await execute(reservation);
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

  async analyze(body: unknown): Promise<AnalysisResult> {
    let parsed: ReturnType<typeof validateAnalyzeRequest>;
    try {
      parsed = validateAnalyzeRequest(body, this.d.registry);
    } catch (e) {
      if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
      throw e;
    }
    const { req, model } = parsed;
    const apiKey = this.d.keys.reveal();
    if (apiKey === null) throw new AppError('NO_KEY', 'No API key is set.');
    return this.#gated('analyze', req.requestId, fingerprint({ p: req.prompt, m: req.model }), (reservation) => this.#executeAnalysis(req, model, apiKey, reservation)) as Promise<AnalysisResult>;
  }

  async #executeAnalysis(req: AnalyzeRequest, model: ModelInfo, apiKey: string, reservation: string): Promise<StoredOutcome<AnalysisResult>> {
    const started = performance.now();
    // ONE request. The submitted prompt travels only inside the delimited user turn, never in the
    // system instruction. Thinking is left at the provider default (levels are unverified for most models).
    const raced = await this.#race((signal) =>
      this.d.gateway.generate({
        apiKey,
        model: req.model,
        systemPrompt: ANALYZER_SYSTEM_INSTRUCTION,
        userPrompt: buildAnalysisUserTurn(req.prompt),
        temperature: model.samplingIgnored === true ? null : ANALYSIS_TEMPERATURE,
        topP: null,
        maxOutputTokens: Math.min(ANALYSIS_MAX_OUTPUT_TOKENS, model.outputTokenLimit),
        thinkingLevel: null,
        jsonOutput: true,
        signal,
      }),
    );
    const latency = performance.now() - started;
    if (raced.kind === 'timeout') {
      await this.d.usage.settle(reservation, 'ambiguous');
      return this.#failure('PROVIDER_TIMEOUT', `No answer within ${Math.round(this.#deadlineMs / 1000)} s. The request may still be processed by the provider and is counted against your budget.`);
    }
    if (raced.kind === 'error') return this.#settleError(reservation, raced.error);

    const raw = raced.value;
    const metrics = buildMetrics(model, raw.usage, latency, this.#now());
    const base = { requestId: req.requestId, model: req.model, finishReason: raw.finishReason, blockReason: raw.blockReason, metrics, replayed: false };
    const withheld = raw.blockReason !== null || (raw.text.trim() === '' && raw.finishReason !== null && WITHHELD.has(raw.finishReason));
    if (withheld) {
      await this.d.usage.settle(reservation, 'blocked', metrics);
      return { ok: true, data: { ...base, outcome: 'blocked', analysis: null, overallScore: null } };
    }
    // The provider call itself succeeded (tokens were spent); the verdict on the content is separate.
    await this.d.usage.settle(reservation, 'success', metrics);
    try {
      const analysis = parseAnalysis(raw.text);
      return { ok: true, data: { ...base, outcome: 'analyzed', analysis, overallScore: computeOverallScore(analysis.scores) } };
    } catch (e) {
      const why = raw.finishReason === 'MAX_TOKENS' ? 'The response hit the output limit and was cut off.' : e instanceof AnalysisFormatError ? 'The response did not match the required structure.' : 'The response could not be read.';
      return this.#failure('ANALYSIS_INVALID', `${why} No analysis was produced and nothing was repaired or guessed. The request was counted against your budget.`);
    }
  }

  // 6B: one structured request evaluating two prompts as data. Neither prompt is executed.
  async compareEvaluate(body: unknown): Promise<CompareEvaluationResult> {
    let req: ReturnType<typeof validateCompareEvaluation>;
    try {
      req = validateCompareEvaluation(body, this.d.registry);
    } catch (e) {
      if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
      throw e;
    }
    const model = this.d.registry.get(req.model) as ModelInfo;
    const apiKey = this.d.keys.reveal();
    if (apiKey === null) throw new AppError('NO_KEY', 'No API key is set.');
    const user = buildCompareUserTurn(req.promptA, req.promptB);
    return this.#gated('compare', req.requestId, fingerprint({ k: 'eval', a: req.promptA, b: req.promptB, m: req.model }), async (reservation) => {
      const r = await this.#callJson<CompareAssessment>(reservation, model, apiKey, COMPARE_SYSTEM_INSTRUCTION, user, parseCompareAssessment, { temperature: COMPARE_TEMPERATURE, maxOutput: COMPARE_MAX_OUTPUT_TOKENS });
      if (r.kind === 'failed') return r.outcome;
      const common = { requestId: req.requestId, model: req.model, ...r.base, replayed: false };
      if (r.kind === 'blocked') return { ok: true, data: { ...common, outcome: 'blocked', assessment: null } };
      return { ok: true, data: { ...common, outcome: 'evaluated', assessment: r.value } };
    }) as Promise<CompareEvaluationResult>;
  }

  // 6C: both prompts run once each, identical config. Both requests are reserved before either is sent.
  async compareRun(body: unknown): Promise<CompareRunResult> {
    let parsed: ReturnType<typeof validateCompareRun>;
    try {
      parsed = validateCompareRun(body, this.d.registry);
    } catch (e) {
      if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
      throw e;
    }
    const { req, model } = parsed;
    const apiKey = this.d.keys.reveal();
    if (apiKey === null) throw new AppError('NO_KEY', 'No API key is set.');
    return this.#gated('compare', req.requestId, fingerprint({ k: 'run', a: req.a, b: req.b, c: req.config }), async (reservationA) => {
      let reservationB: string;
      try {
        reservationB = await this.d.usage.reserve('generation', 'compare');
      } catch (e) {
        await this.d.usage.refund(reservationA); // nothing was sent
        return e instanceof AppError ? this.#failure(e.code, e.message, e.reason) : this.#failure('INTERNAL', 'Unexpected server error.');
      }
      const side = async (id: string, input: typeof req.a, reservation: string): Promise<SideRun> => {
        let out: StoredOutcome<GenerateResult>;
        try {
          out = await this.#execute({ requestId: `${req.requestId}-${id}`, input, config: req.config }, model, apiKey, reservation);
        } catch {
          await this.d.usage.settle(reservation, 'ambiguous');
          out = this.#failure('INTERNAL', 'Unexpected server error.');
        }
        return out.ok ? { ok: true, result: out.data } : { ok: false, error: { code: out.code, message: out.message, ...(out.reason ? { reason: out.reason } : {}) } };
      };
      const a = await side('a', req.a, reservationA);
      const b = await side('b', req.b, reservationB); // a failed A never cancels B, and nothing is retried
      const okCount = [a, b].filter((x) => x.ok).length;
      return { ok: true, data: { requestId: req.requestId, status: okCount === 2 ? 'complete' : okCount === 1 ? 'partial' : 'failed', sides: [a, b], replayed: false } };
    }) as Promise<CompareRunResult>;
  }

  #projects(): ProjectStore {
    if (!this.d.projects) throw new AppError('INTERNAL', 'Project storage is not available.');
    return this.d.projects;
  }

  // One structured provider request for the project features. Same deadline, orphan tracking and
  // settlement rules as the analyzer. The provider call succeeded once it answers; the verdict on
  // the content (strict parse) is separate and never repaired or retried.
  async #callJson<T>(reservation: string, model: ModelInfo, apiKey: string, system: string, user: string, parse: (raw: string) => T, opts: { temperature: number; maxOutput: number } = { temperature: GENERATION_TEMPERATURE, maxOutput: GENERATION_MAX_OUTPUT_TOKENS }): Promise<
    | { kind: 'failed'; outcome: StoredOutcome<never> }
    | { kind: 'blocked'; base: { finishReason: string | null; blockReason: string | null; metrics: ProjectGenerateResult['metrics'] } }
    | { kind: 'ok'; value: T; base: { finishReason: string | null; blockReason: string | null; metrics: ProjectGenerateResult['metrics'] } }
  > {
    const started = performance.now();
    const raced = await this.#race((signal) =>
      this.d.gateway.generate({
        apiKey,
        model: model.id,
        systemPrompt: system,
        userPrompt: user,
        temperature: model.samplingIgnored === true ? null : opts.temperature,
        topP: null,
        maxOutputTokens: Math.min(opts.maxOutput, model.outputTokenLimit),
        thinkingLevel: null,
        jsonOutput: true,
        signal,
      }),
    );
    const latency = performance.now() - started;
    if (raced.kind === 'timeout') {
      await this.d.usage.settle(reservation, 'ambiguous');
      return { kind: 'failed', outcome: this.#failure('PROVIDER_TIMEOUT', `No answer within ${Math.round(this.#deadlineMs / 1000)} s. The request may still be processed by the provider and is counted against your budget.`) };
    }
    if (raced.kind === 'error') return { kind: 'failed', outcome: await this.#settleError(reservation, raced.error) };
    const raw = raced.value;
    const metrics = buildMetrics(model, raw.usage, latency, this.#now());
    const base = { finishReason: raw.finishReason, blockReason: raw.blockReason, metrics };
    if (raw.blockReason !== null || (raw.text.trim() === '' && raw.finishReason !== null && WITHHELD.has(raw.finishReason))) {
      await this.d.usage.settle(reservation, 'blocked', metrics);
      return { kind: 'blocked', base };
    }
    await this.d.usage.settle(reservation, 'success', metrics);
    try {
      return { kind: 'ok', value: parse(raw.text), base };
    } catch {
      const why = raw.finishReason === 'MAX_TOKENS' ? 'The response hit the output limit and was cut off.' : 'The response did not match the required structure or contained something that must not be stored.';
      return { kind: 'failed', outcome: this.#failure('GENERATION_INVALID', `${why} Nothing was saved and nothing was repaired or guessed. The request was counted against your budget.`) };
    }
  }

  // Context-aware prompt generation: local checks first (none of them reserves budget or calls the provider).
  async projectGenerate(projectId: string, body: unknown): Promise<ProjectGenerateResult> {
    let req: ReturnType<typeof validateGenerateProject>;
    try {
      req = validateGenerateProject(body, this.d.registry);
    } catch (e) {
      if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
      throw e;
    }
    const model = this.d.registry.get(req.model) as ModelInfo;
    const apiKey = this.d.keys.reveal();
    if (apiKey === null) throw new AppError('NO_KEY', 'No API key is set.');
    const projects = this.#projects();
    const inputs = await projects.contextInputs(projectId);
    if (inputs.instructions.revision === 0) throw new AppError('PROJECT_INCOMPLETE', 'Set the project instructions before generating prompts.');
    const build = buildContext(inputs, req.task, req.knowledgeIds);
    const plan = build.plan;
    if (!plan.fits) throw new AppError('CONTEXT_TOO_LARGE', 'The mandatory context (instructions, memory and task) does not fit the context budget. Mandatory instructions are never dropped. Shorten the task, instructions or memory, or raise the project budget. No request was sent.');
    if (plan.needsApproval && req.acceptedSnapshot === undefined) {
      throw new AppError('CONTEXT_TOO_LARGE', 'Some selected knowledge files do not fit the context budget. Review the context preview and approve the exclusions, or raise the budget. No request was sent.');
    }
    if (plan.needsApproval && req.acceptedSnapshot !== plan.snapshot) {
      throw new AppError('CONFLICT', 'The project content changed after you reviewed the context. Review the new preview and approve again. No request was sent.');
    }
    await projects.ensureHistoryRoom(projectId);
    const user = assemble(build.sections);
    return this.#gated('projectGenerate', req.requestId, fingerprint({ p: projectId, s: plan.snapshot, m: req.model }), async (reservation) => {
      const r = await this.#callJson(reservation, model, apiKey, PROJECT_SYSTEM_INSTRUCTION, user, parseGeneratedPrompt);
      if (r.kind === 'failed') return r.outcome;
      const common = { requestId: req.requestId, projectId, model: req.model, plan, ...r.base, replayed: false };
      if (r.kind === 'blocked') return { ok: true, data: { ...common, outcome: 'blocked', generated: null, historyEntryId: null, historySaved: false, historyNote: null } };
      let historyEntryId: string | null = null;
      let historyNote: string | null = null;
      try {
        const entry = await projects.addHistory(projectId, {
          model: req.model,
          task: req.task,
          prompt: r.value.prompt,
          notes: r.value.notes,
          context: { memoryVersion: build.memoryVersion, knowledge: build.includedKnowledge, estTokens: plan.estTokensTotal },
        });
        historyEntryId = entry.id;
      } catch (e) {
        historyNote = e instanceof AppError && e.code === 'NOT_FOUND' ? 'The project was deleted while the prompt was being generated, so it was not saved to history.' : 'The prompt could not be saved to project history. Copy it now.';
      }
      return { ok: true, data: { ...common, outcome: 'generated', generated: r.value, historyEntryId, historySaved: historyEntryId !== null, historyNote } };
    }) as Promise<ProjectGenerateResult>;
  }

  // Memory summarization: proposes only. Nothing is written; approval is a separate local action.
  async summarizeMemory(projectId: string, body: unknown): Promise<SummarizeMemoryResult> {
    let req: ReturnType<typeof validateSummarize>;
    try {
      req = validateSummarize(body, this.d.registry);
    } catch (e) {
      if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
      throw e;
    }
    const model = this.d.registry.get(req.model) as ModelInfo;
    const apiKey = this.d.keys.reveal();
    if (apiKey === null) throw new AppError('NO_KEY', 'No API key is set.');
    const mem = await this.#projects().getMemory(projectId);
    if (mem.version !== req.baseVersion) throw new AppError('CONFLICT', 'The project memory changed since you loaded it. Reload it and try again. No request was sent.');
    const sections: Section[] = [
      { label: 'MEMORY', title: `Current project memory (confirmed by the user, version ${mem.version})`, body: mem.current?.content ?? '(empty: no memory has been confirmed yet)' },
      { label: 'REPORT', title: 'Implementation report (unverified claims by the user)', body: req.report },
    ];
    const user = assemble(sections, { intro: MEMORY_INTRO });
    const reportHash = fingerprint(req.report);
    return this.#gated('memorySummarize', req.requestId, fingerprint({ p: projectId, b: req.baseVersion, m: req.model, r: reportHash, c: fingerprint(mem.current?.content ?? '') }), async (reservation) => {
      const r = await this.#callJson<MemoryProposal>(reservation, model, apiKey, MEMORY_SYSTEM_INSTRUCTION, user, (raw) => parseMemoryProposal(raw, req.baseVersion));
      if (r.kind === 'failed') return r.outcome;
      const common = { requestId: req.requestId, projectId, model: req.model, ...r.base, replayed: false };
      if (r.kind === 'blocked') return { ok: true, data: { ...common, outcome: 'blocked', proposal: null } };
      return { ok: true, data: { ...common, outcome: 'proposed', proposal: r.value } };
    }) as Promise<SummarizeMemoryResult>;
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
    return this.#failure('PROVIDER_ERROR', error instanceof ProviderFailure ? error.message : 'The provider request failed.', error instanceof ProviderFailure ? error.reason : undefined);
  }

  #failure(code: ErrorCode, message: string, reason?: ProviderReason): StoredOutcome<never> {
    return { ok: false, code, message, ...(reason ? { reason } : {}) };
  }

  #replayOrThrow(outcome: StoredOutcome<AnyResult>, replayed: boolean): AnyResult {
    if (outcome.ok) return { ...outcome.data, replayed };
    throw new AppError(outcome.code, outcome.message, outcome.reason);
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
      const raced = await this.#race((signal) => this.d.gateway.checkKey({ apiKey, model: model.id, signal }), Math.min(this.#deadlineMs, KEY_TEST_DEADLINE_MS));
      if (raced.kind === 'ok') {
        await this.d.usage.settle(reservation, 'success');
        return { reachable: true, model: model.id };
      }
      if (raced.kind === 'timeout') {
        await this.d.usage.settle(reservation, 'ambiguous');
        throw new AppError('PROVIDER_TIMEOUT', 'The connection test timed out. It may still be processed by the provider and is counted against your budget.');
      }
      const out = await this.#settleError(reservation, raced.error);
      throw new AppError(out.ok || out.code === 'BUSY' ? 'PROVIDER_ERROR' : out.code, out.ok ? 'failed' : out.message, out.ok ? undefined : out.reason);
    } finally {
      this.#release('keyTest', token);
    }
  }

  async resetUsage(): Promise<void> {
    await this.d.usage.reset();
  }
}
