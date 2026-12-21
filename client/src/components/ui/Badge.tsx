import type { ReactNode } from 'react';

type Tone = 'accent' | 'neutral';

const tones: Record<Tone, string> = {
  accent: 'border-accent/30 bg-accent/10 text-accent-soft',
  neutral: 'border-line bg-panel-2 text-zinc-400',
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
