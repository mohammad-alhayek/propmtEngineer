import { useState } from 'react';
import { useLocation } from 'react-router';
import { AiComparison } from '../components/comparison/AiComparison';
import { LocalComparison } from '../components/comparison/LocalComparison';
import { PromptSource } from '../components/comparison/PromptSource';
import { RunComparison } from '../components/comparison/RunComparison';
import { Badge } from '../components/ui/Badge';
import { PageHeader } from '../components/ui/PageHeader';

type Mode = 'local' | 'ai' | 'run';
const MODES: [Mode, string][] = [['local', 'Local comparison'], ['ai', 'AI comparison'], ['run', 'Run both']];

export default function Comparison() {
  // Another page can hand a prompt over via router state. It is only placed in a field; nothing runs.
  const handoff = useLocation().state as { a?: unknown; b?: unknown } | null;
  const [a, setA] = useState(typeof handoff?.a === 'string' ? handoff.a : '');
  const [b, setB] = useState(typeof handoff?.b === 'string' ? handoff.b : '');
  const [mode, setMode] = useState<Mode>('local');
  return (
    <>
      <PageHeader
        title="Prompt Comparison"
        description="Compare two prompts. The local comparison is instant and free. An AI evaluation or a run of both prompts is a separate, explicit step."
        badge={<Badge tone="good">Available</Badge>}
      />
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        <PromptSource label="A" text={a} onChange={setA} />
        <PromptSource label="B" text={b} onChange={setB} />
      </div>
      <div role="tablist" aria-label="Comparison type" className="mb-5 flex flex-wrap gap-2">
        {MODES.map(([id, label]) => (
          <button key={id} role="tab" type="button" id={`cmp-tab-${id}`} aria-selected={mode === id} aria-controls="cmp-panel" onClick={() => setMode(id)} className={`rounded-lg border px-3 py-1.5 text-sm ${mode === id ? 'border-accent bg-accent/10 text-white' : 'border-line bg-panel-2 text-zinc-300 hover:border-accent/50'}`}>{label}</button>
        ))}
      </div>
      <div role="tabpanel" id="cmp-panel" aria-labelledby={`cmp-tab-${mode}`}>
        {mode === 'local' && <LocalComparison a={a} b={b} />}
        {mode === 'ai' && <AiComparison a={a} b={b} />}
        {mode === 'run' && <RunComparison a={a} b={b} />}
      </div>
    </>
  );
}
