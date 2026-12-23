import { useRef, useState } from 'react';
import { COMPARE_CRITERIA, LIMITS } from '@promptforge/shared';
import type { CompareEvaluationResult, PromptFindings } from '@promptforge/shared';
import { useApi } from '../../context/ApiContext';
import { useI18n } from '../../i18n';
import { MetricsPanel } from '../MetricsPanel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, hint, h2, label, type ApiError } from '../project/shared';

function Findings({ title, f }: { title: string; f: PromptFindings }) {
  const { t } = useI18n();
  const x = t.analyzer;
  const lists: [string, string[]][] = [[x.strengths, f.strengths], [x.weaknesses, f.weaknesses], [x.missing, f.missingRequirements], [t.comparison.ai.unnecessary, f.unnecessaryInstructions]];
  return (
    <Card aria-label={title}>
      <h2 className={h2}>{title}</h2>
      {lists.map(([name, items]) => (
        <div key={name} className="mb-3 last:mb-0">
          <p className="text-sm font-medium text-strong">{name}</p>
          {items.length === 0 ? <p className="text-sm text-subtle">{t.comparison.ai.noneNoted}</p> : <ul dir="auto" className="mt-1 list-disc space-y-1 ps-5 text-sm text-fg">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
        </div>
      ))}
    </Card>
  );
}

export function AiComparison({ a, b }: { a: string; b: string }) {
  const { t } = useI18n();
  const x = t.comparison.ai;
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
  const blockReason = !models ? t.common.loadingModels : ctx.keyConfigured !== true ? t.common.setKeyFirst : usage?.state !== 'ok' ? t.common.usageBlocked : remaining <= 0 ? t.common.budgetUsedUp : a.trim() === '' || b.trim() === '' ? x.needBoth : tooLong ? x.tooLong(LIMITS.analyzePromptChars.toLocaleString('en-US')) : !confirm ? x.needConfirm : null;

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
    <div className="space-y-4" aria-label={t.comparison.modeAi}>
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-strong">{t.comparison.modeAi}</h2><Badge tone="accent">{x.badge}</Badge></div>
        <p className="text-sm text-muted">{x.explain}</p>
        <label htmlFor="ai-model" className={`${label} mt-3`}>{x.model}</label>
        <select id="ai-model" className={field} value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)}>
          {models?.models.map((m) => <option key={m.id} value={m.id}>{m.label}{m.recommended ? ` ${t.common.recommended}` : ''}</option>)}
        </select>
        <label className="mt-3 flex items-start gap-2 text-sm text-fg"><input type="checkbox" checked={confirm} disabled={running} onChange={(e) => setConfirm(e.target.checked)} /><span>{x.confirm}</span></label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button disabled={running || blockReason !== null} onClick={() => void onEvaluate()}>{running ? x.running : x.button}</Button>
          <span className="text-sm text-subtle">{usage ? t.common.leftToday(remaining) : ''}</span>
        </div>
        {blockReason && !running && <p className={hint}>{blockReason}</p>}
      </Card>
      {running && <Card><p className="text-sm text-muted">{t.common.waitNote(x.running)}</p></Card>}
      {error && <ErrorCard error={error} />}
      {result?.outcome === 'blocked' && <Card role="alert" className="border-danger/40"><Badge tone="bad">{t.common.blocked}</Badge><p className="mt-2 text-sm text-danger">{x.blocked}{result.blockReason ? ` (${result.blockReason})` : ''}{x.stillCounted}</p></Card>}
      {as && result && (
        <>
          <Card aria-label={x.recommendation}>
            <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-strong">{x.recommendation}</h2><Badge tone="accent">{x.subjective}</Badge></div>
            <p data-testid="verdict" className="text-lg font-semibold text-strong">{as.recommendation.verdict === 'none' ? x.noPreference : x.preferred(as.recommendation.verdict)}</p>
            <p dir="auto" className="mt-1 text-sm text-fg">{as.recommendation.reasoning}</p>
            <p className={hint}>{x.opinion}</p>
          </Card>
          <Card aria-label={x.criteriaAria}>
            <h2 className={h2}>{x.criteriaAria} <span className="text-sm font-normal text-subtle">{x.qualifier}</span></h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-subtle"><th scope="col" className="py-1 text-start font-medium">{t.common.criterionColumn}</th><th scope="col" className="text-start">A</th><th scope="col" className="text-start">B</th><th scope="col" className="text-start">{t.common.noteColumn}</th></tr></thead>
                <tbody>
                  {COMPARE_CRITERIA.map((c) => (
                    <tr key={c} className="border-t border-line align-top text-fg"><th scope="row" className="py-1.5 pe-2 text-start font-normal text-fg">{x.criterion[c]}</th><td className="pe-3">{as.scores[c].a}</td><td className="pe-3">{as.scores[c].b}</td><td dir="auto" className="text-muted">{as.scores[c].note}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="grid gap-4 md:grid-cols-2"><Findings title={t.comparison.source.heading('A')} f={as.a} /><Findings title={t.comparison.source.heading('B')} f={as.b} /></div>
          <MetricsPanel metrics={result.metrics} title={x.usageTitle} />
          {result.replayed && <p className={hint}>{t.common.replayed}</p>}
        </>
      )}
    </div>
  );
}
