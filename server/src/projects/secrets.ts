// Best-effort scan for secret-shaped strings. It is a guard, not a guarantee: it cannot recognise
// every credential format. It returns a generic label and NEVER the matched text.
const PATTERNS: [RegExp, string][] = [
  [/AIza[0-9A-Za-z_-]{30,}/, 'a Google API key'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'an API key (sk-…)'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/, 'a GitHub token'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, 'an AWS access key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]{30,}=*/, 'a bearer token'],
  [/\b(?:api[_-]?key|secret|token|password|passwd|pwd|client[_-]?secret)\b["']?\s*[:=]\s*["']?[A-Za-z0-9_\-./+=]{20,}/i, 'a key/secret assignment'],
];

export function scanSecrets(text: string): string | null {
  for (const [re, label] of PATTERNS) if (re.test(text)) return label;
  return null;
}
