import { createHash } from 'node:crypto';
import type { ErrorCode, ProviderReason } from '@promptforge/shared';

// A stored terminal outcome. Failures are stored too: after a provider call may have happened,
// a repeat of the same requestId must not spend budget again.
export type StoredOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string; reason?: ProviderReason }
  | { ok: false; code: 'IDEMPOTENCY_CONFLICT'; message: string; reason?: ProviderReason; retained: false };

export type Begin<T> =
  | { kind: 'new' }
  | { kind: 'replay'; outcome: StoredOutcome<T> }
  | { kind: 'inflight' }
  | { kind: 'conflict' };

interface Entry<T> {
  fingerprint: string;
  at: number;
  state: 'inflight' | 'done';
  outcome?: StoredOutcome<T>;
  size: number;
}

export interface IdempotencyLimits {
  maxEntries: number;
  ttlMs: number;
  maxBytes: number;
}
export const DEFAULT_IDEMPOTENCY_LIMITS: IdempotencyLimits = { maxEntries: 50, ttlMs: 10 * 60_000, maxBytes: 4 * 1024 * 1024 };

export const fingerprint = (canonical: unknown): string => createHash('sha256').update(JSON.stringify(canonical)).digest('hex');

// Scope = operation + API-key generation + requestId. The fingerprint (hash of the canonical
// request) decides replay vs conflict.
export class IdempotencyCache<T> {
  #entries = new Map<string, Entry<T>>();
  constructor(
    private readonly limits: IdempotencyLimits = DEFAULT_IDEMPOTENCY_LIMITS,
    private readonly now: () => number = Date.now,
  ) {}

  static scope(operation: string, keyGeneration: number, requestId: string): string {
    return `${operation}|${keyGeneration}|${requestId}`;
  }

  get size(): number {
    return this.#entries.size;
  }
  get bytes(): number {
    let n = 0;
    for (const e of this.#entries.values()) n += e.size;
    return n;
  }

  #prune(): void {
    const t = this.now();
    for (const [k, e] of this.#entries) if (e.state === 'done' && t - e.at > this.limits.ttlMs) this.#entries.delete(k);
  }

  begin(scope: string, fp: string): Begin<T> {
    this.#prune();
    const e = this.#entries.get(scope);
    if (!e) {
      this.#entries.set(scope, { fingerprint: fp, at: this.now(), state: 'inflight', size: 0 });
      return { kind: 'new' };
    }
    if (e.fingerprint !== fp) return { kind: 'conflict' };
    return e.state === 'inflight' || !e.outcome ? { kind: 'inflight' } : { kind: 'replay', outcome: e.outcome };
  }

  // The request never reached the provider (validation/lock/budget): forget it so it can be retried.
  abandon(scope: string): void {
    const e = this.#entries.get(scope);
    if (e?.state === 'inflight') this.#entries.delete(scope);
  }

  complete(scope: string, outcome: StoredOutcome<T>): void {
    const e = this.#entries.get(scope);
    if (!e) return;
    const size = Buffer.byteLength(JSON.stringify(outcome));
    e.state = 'done';
    e.at = this.now();
    if (size > this.limits.maxBytes) {
      e.outcome = { ok: false, code: 'IDEMPOTENCY_CONFLICT', message: 'This request was already processed; its result was too large to retain.', retained: false };
      e.size = 0;
    } else {
      e.outcome = outcome;
      e.size = size;
    }
    // Evict oldest completed entries first; in-flight entries are never evicted.
    while (this.#entries.size > this.limits.maxEntries || this.bytes > this.limits.maxBytes) {
      const oldest = [...this.#entries.entries()].filter(([, v]) => v.state === 'done' && v !== e).sort((a, b) => a[1].at - b[1].at)[0];
      if (!oldest) break;
      this.#entries.delete(oldest[0]);
    }
  }
}
