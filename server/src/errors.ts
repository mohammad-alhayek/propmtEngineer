import type { ApiResult, ErrorCode, ProviderReason } from '@promptforge/shared';

export const HTTP_STATUS: Record<ErrorCode, number> = {
  BUDGET_EXCEEDED: 429,
  BUSY: 409,
  NO_KEY: 400,
  PROVIDER_ERROR: 502,
  PROVIDER_TIMEOUT: 504,
  INVALID_INPUT: 400,
  USAGE_FILE_CORRUPT: 423,
  USAGE_UNRELIABLE: 423,
  IDEMPOTENCY_CONFLICT: 409,
  ANALYSIS_INVALID: 502,
  GENERATION_INVALID: 502,
  CONTEXT_TOO_LARGE: 422,
  CONFLICT: 409,
  LIMIT_EXCEEDED: 422,
  SECRET_DETECTED: 422,
  PROJECT_DATA_CORRUPT: 423,
  PROJECT_INCOMPLETE: 422,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INTERNAL: 500,
};

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly reason?: ProviderReason,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function fail(code: ErrorCode, message: string, reason?: ProviderReason): ApiResult<never> {
  return { ok: false, error: { code, message, ...(reason ? { reason } : {}) } };
}
