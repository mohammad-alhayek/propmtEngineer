import type { ProviderReason } from '@promptforge/shared';
import type { ClientErrorCode } from '../api/client';
import type { Messages } from '../i18n';
import { translateAr } from '../i18n/serverMessages.ar';

export interface ShownError {
  code: ClientErrorCode;
  message: string;
  reason?: ProviderReason;
}

/** Translates a fixed message from the backend or storage layer; `fallback` covers unknown ones. */
export const localize = (t: Messages, message: string, fallback: string): string =>
  t.lang === 'ar' ? (translateAr(message) ?? fallback) : message;

export function errorText(t: Messages, e: ShownError): string {
  if (e.reason) return t.errors.reason[e.reason];
  return localize(t, e.message, t.errors.code[e.code]);
}

// Errors after which a provider call may have happened and was counted against the budget.
export const COUNTED: ClientErrorCode[] = ['PROVIDER_ERROR', 'PROVIDER_TIMEOUT', 'ANALYSIS_INVALID', 'GENERATION_INVALID'];
