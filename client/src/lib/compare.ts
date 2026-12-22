import { estimateTokens } from '@promptforge/shared';

// Local, deterministic helpers for prompt comparison. Nothing here contacts the provider.
export interface TextStats {
  chars: number;
  lines: number;
  words: number;
  tokens: number; // ≈ approx., local estimate (about 4 characters per token)
}

export function textStats(t: string): TextStats {
  return { chars: t.length, lines: t === '' ? 0 : t.split('\n').length, words: t.trim() === '' ? 0 : t.trim().split(/\s+/).length, tokens: estimateTokens(t) };
}

/** Percentage difference of b relative to a. null (shown as N/A) when either is missing or a is 0. */
export function pctDiff(a: number | null, b: number | null): number | null {
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b) || a === 0) return null;
  return ((b - a) / a) * 100;
}
export const fmtPct = (p: number | null): string => (p === null ? 'N/A' : `${p > 0 ? '+' : ''}${p.toFixed(1)}%`);
export const fmtNum = (n: number | null): string => (n === null ? 'N/A' : n.toLocaleString('en-US'));

export interface OutputChecks {
  contains: string;
  excludes: string;
  maxChars: number | null;
  validJson: boolean;
}
export const NO_CHECKS: OutputChecks = { contains: '', excludes: '', maxChars: null, validJson: false };

export function runChecks(output: string, c: OutputChecks): { label: string; pass: boolean }[] {
  const out: { label: string; pass: boolean }[] = [];
  if (c.contains !== '') out.push({ label: `contains “${c.contains}”`, pass: output.includes(c.contains) });
  if (c.excludes !== '') out.push({ label: `does not contain “${c.excludes}”`, pass: !output.includes(c.excludes) });
  if (c.maxChars !== null) out.push({ label: `at most ${c.maxChars} characters`, pass: output.length <= c.maxChars });
  if (c.validJson) {
    let ok = true;
    try {
      JSON.parse(output);
    } catch {
      ok = false;
    }
    out.push({ label: 'is valid JSON', pass: ok });
  }
  return out;
}
