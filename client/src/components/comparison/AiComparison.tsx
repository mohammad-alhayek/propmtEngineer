import { useRef, useState } from 'react';
import { COMPARE_CRITERIA, COMPARE_CRITERION_LABELS, LIMITS } from '@promptforge/shared';
import type { CompareEvaluationResult, PromptFindings } from '@promptforge/shared';
import { useApi } from '../../context/ApiContext';
import { MetricsPanel } from '../MetricsPanel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, hint, h2, type ApiError } from '../project/shared';

function Findings({ title, f }: { title: string; f: PromptFindings }) {
  const lists: [string, string[]][] = [['Strengths', f.strengths], ['Weaknesses', f.weaknesses], ['Missing requirements', f.missingRequirements], ['Unnecessary instructions', f.unnecessaryInstructions]];
  return (
    <Card aria-label={title}>
      <h2 className={h2}>{title}</h2>
      {lists.map(([name, items]) => (
        <div key={name} className="mb-3 last:mb-0">
          <p className="text-sm font-medium text-white">{name}</p>
          {items.length === 0 ? <p className="text-sm text-zinc-400">None noted.</p> : <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-zinc-200">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
        </div>
      ))}
    </Card>
  );
}

export function AiComparison({ a, b }: { a: string; b: string }) {
  const ctx = useApi();
  const { models, usage } = ctx;
  const [modelId, setModelId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CompareEvaluationResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const inFlight = useRef(false);
  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const tooLong = a.length > LIMITS.analyzePromptChars || b.length > LIMITS.analyzePromptChars;
  const blockReason = !models ? 'Loading models…' : ctx.keyConfigured !== true ? 'Set an API key in API Settings first.' : usage?.state !== 'ok' ? 'Usage tracking is blocked or unreliable. Open API Settings to resolve it.' : remaining <= 0 ? 'The daily generation budget is used up.' : a.trim() === '' || b.trim() === '' ? 'Both prompts need text.' : tooLong ? `Each prompt must be at most ${LIMITS.analyzePromptChars.toLocaleString('en-US')} characters.` : !confirm ? 'Tick the confirmation to enable the request.' : null;

  async function onEvaluate() {
    if (inFlight.current || running || blockReason || !model) return;
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setResult(null);
    const r = await ctx.compareEvaluate({ requestId: crypto.randomUUID(), model: model.id, promptA: a, promptB: b, confirm: true });
    inFlight.current = false;
    setRunning(false);
    setConfirm(false);
    if (r.ok) setResult(r.data);
    else setError(r.error);
  }

  const as = result?.assessment ?? null;
  return (
    <div className="space-y-4" aria-label="AI comparison">
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">AI comparison</h2><Badge tone="accent">Subjective assessment</Badge></div>
        <p className="text-sm text-zinc-300">Gemini evaluates both prompts as text and does not run either. One structured request; up to 8,192 output tokens; no automatic retry.</p>
        <label htmlFor="ai-model" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Evaluator model</label>
        <select id="ai-model" className={field} value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)}>
          {models?.models.map((m) => <option key={m.id} value={m.id}>{m.label}{m.recommended ? ' (recommended)' : ''}</option>)}
        </select>
        <label className="mt-3 flex items-start gap-2 text-sm text-zinc-200"><input type="checkbox" checked={confirm} disabled={running} onChange={(e) => setConfirm(e.target.checked)} /><span>I confirm sending both prompts to Gemini for evaluation (1 generation request).</span></label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button disabled={running || blockReason !== null} onClick={() => void onEvaluate()}>{running ? 'Evaluating…' : 'Evaluate with AI (1 generation request)'}</Button>
          <span className="text-sm text-zinc-400">{usage ? `${remaining} left today` : ''}</span>
        </div>
        {blockReason && !running && <p className={hint}>{blockReason}</p>}
      </Card>
      {running && <Card><p className="text-sm text-zinc-300">Evaluating… This cannot be cancelled once sent, and the request is counted whatever happens.</p></Card>}
      {error && <ErrorCard error={error} />}
      {result?.outcome === 'blocked' && <Card role="alert" className="border-red-400/30"><Badge tone="bad">Blocked</Badge><p className="mt-2 text-sm text-red-200">No assessment was produced; the provider blocked the request{result.blockReason ? ` (${result.blockReason})` : ''}. It was still counted against your budget.</p></Card>}
      {as && result && (
        <>
          <Card aria-label="Recommendation">
            <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">Recommendation</h2><Badge tone="accent">Subjective</Badge></div>
            <p data-testid="verdict" className="text-lg font-semibold text-white">{as.recommendation.verdict === 'none' ? 'No clear preference' : `Prompt ${as.recommendation.verdict} is preferred`}</p>
            <p className="mt-1 text-sm text-zinc-200">{as.recommendation.reasoning}</p>
            <p className={hint}>This is the model’s opinion, not a measurement. It is not based on length, speed or cost, and neither prompt was run. Judge it against your own goal.</p>
          </Card>
          <Card aria-label="Criteria">
            <h2 className={h2}>Criteria <span className="font-normal normal-case text-zinc-400">(subjective, 0–100)</span></h2>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-zinc-400"><th scope="col" className="py-1 font-medium">Criterion</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Note</th></tr></thead>
              <tbody>
                {COMPARE_CRITERIA.map((c) => (
                  <tr key={c} className="border-t border-line/60 align-top text-zinc-100"><th scope="row" className="py-1.5 pr-2 text-left font-normal text-zinc-200">{COMPARE_CRITERION_LABELS[c]}</th><td className="pr-3">{as.scores[c].a}</td><td className="pr-3">{as.scores[c].b}</td><td className="text-zinc-300">{as.scores[c].note}</td></tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="grid gap-4 md:grid-cols-2"><Findings title="Prompt A" f={as.a} /><Findings title="Prompt B" f={as.b} /></div>
          <MetricsPanel metrics={result.metrics} title="Evaluation request usage" />
          {result.replayed && <p className={hint}>Shown from an identical earlier request; no new provider call was made.</p>}
        </>
      )}
    </div>
  );
}
