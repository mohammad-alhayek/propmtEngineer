import type { ClientErrorCode } from '../api/client';

export const ERROR_TITLE: Partial<Record<ClientErrorCode, string>> = {
  NO_KEY: 'No API key',
  BUDGET_EXCEEDED: 'Daily budget reached',
  BUSY: 'Busy',
  PROVIDER_ERROR: 'Provider error',
  PROVIDER_TIMEOUT: 'No answer in time',
  INVALID_INPUT: 'Invalid input',
  USAGE_FILE_CORRUPT: 'Usage tracking blocked',
  USAGE_UNRELIABLE: 'Usage tracking unreliable',
  IDEMPOTENCY_CONFLICT: 'Request conflict',
  ANALYSIS_INVALID: 'Analysis could not be used',
  UNREACHABLE: 'Server unreachable',
  FORBIDDEN: 'Request refused',
};

// Errors after which a provider call may have happened and was counted against the budget.
export const COUNTED: ClientErrorCode[] = ['PROVIDER_ERROR', 'PROVIDER_TIMEOUT', 'ANALYSIS_INVALID'];
