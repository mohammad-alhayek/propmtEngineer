import type { ReactNode } from 'react';

type Tone = 'accent' | 'neutral' | 'good' | 'warn' | 'bad';

const tones: Record<Tone, string> = {
  accent: 'border-accent/30 bg-accent/10 text-accent-soft',
  neutral: 'border-line bg-panel-2 text-subtle',
  good: 'border-success/30 bg-success/10 text-success',
  warn: 'border-warning/30 bg-warning/10 text-warning',
  bad: 'border-danger/30 bg-danger/10 text-danger',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex max-w-full items-center break-words rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
