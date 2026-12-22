import type { ReactNode } from 'react';

type Tone = 'accent' | 'neutral' | 'good' | 'warn' | 'bad';

const tones: Record<Tone, string> = {
  accent: 'border-accent/30 bg-accent/10 text-accent-soft',
  neutral: 'border-line bg-panel-2 text-zinc-400',
  good: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  warn: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  bad: 'border-red-400/30 bg-red-400/10 text-red-300',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
