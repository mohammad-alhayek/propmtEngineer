// Shared contracts between client and server.
// Phase 1 keeps this minimal: only what both sides need to prove the wiring.
// Domain types (metrics, runs, comparisons...) arrive with the phases that use them.

export const APP_NAME = 'PromptForge';
// Single source of truth for local addressing. The server listens on these and the
// Vite dev proxy targets them, so the two cannot drift apart silently.
export const LOOPBACK_HOST = '127.0.0.1';
export const DEFAULT_SERVER_PORT = 3001;
export const DEFAULT_CLIENT_PORT = 5173;

export type ErrorCode =
  | 'BUDGET_EXCEEDED'
  | 'BUSY'
  | 'NO_KEY'
  | 'PROVIDER_ERROR'
  | 'INVALID_INPUT'
  | 'USAGE_FILE_CORRUPT';

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string } };

export interface HealthInfo {
  name: string;
  status: 'ok';
}
