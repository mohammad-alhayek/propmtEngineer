import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ANALYSIS_CRITERIA, ANALYSIS_RUBRIC, LIMITS, estimateTokens, scoreBand } from '@promptforge/shared';
import type { AnalysisResult } from '@promptforge/shared';
import type { ClientErrorCode } from '../api/client';
import { MetricsPanel } from '../components/MetricsPanel';
import { SaveToLibrary } from '../components/SaveToLibrary';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { ErrorCard } from '../components/project/shared';
import { field, h2, hint, label } from '../components/ui/styles';
import { useApi } from '../context/ApiContext';
import { useI18n, type Msg } from '../i18n';
const fmt = (n: number) => n.toLocaleString('en-US');

function BulletList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <Card>
      <h2 className={h2}>{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-subtle">{empty}</p>
      ) : (
        <ul dir="auto" className="space-y-2 text-sm text-fg">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ScoreBar({ name, score }: { name: string; score: number }) {
  return (
    <div
      role="progressbar"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score}
      className="h-2 w-full overflow-hidden rounded-full bg-panel-2"
    >
      <div className="h-full rounded-full bg-accent" style={{ width: `${score}%` }} />
    </div>
  );
}

export default function Analyzer() {
  const { t } = useI18n();
  const x = t.analyzer;
  const api = useApi();
  const navigate = useNavigate();
  const { models, usage } = api;
  // A generated project prompt can be handed over via router state. It is only placed in the field; nothing runs.
  const handoff = (useLocation().state as { prompt?: unknown } | null)?.prompt;
  const [prompt, setPrompt] = useState(typeof handoff === 'string' ? handoff : '');
  const [modelId, setModelId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [analyzed, setAnalyzed] = useState('');
  const [error, setError] = useState<{ code: ClientErrorCode; message: string } | null>(null);
  const [copyNote, setCopyNote] = useState<{ text: Msg } | null>(null);
  const inFlight = useRef(false);

  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const tooLong = prompt.length > LIMITS.analyzePromptChars;
  const blockReason = !models
    ? t.common.loadingModels
    : api.keyConfigured !== true
      ? t.common.setKeyFirst
      : usage?.state !== 'ok'
        ? t.common.usageBlocked
        : remaining <= 0
          ? t.common.budgetUsedUp
          : prompt.trim() === ''
            ? x.needPrompt
            : tooLong
              ? x.tooLong(fmt(LIMITS.analyzePromptChars))
              : null;

  async function onAnalyze(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || running || blockReason || !model) return; // one submission at a time
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setResult(null);
    setCopyNote(null);
    setAnalyzed(prompt);
    // Fresh id per click: pressing Analyze again is a new, deliberate request. No automatic retry.
    const r = await api.analyze({ requestId: crypto.randomUUID(), prompt, model: model.id });
    inFlight.current = false;
    setRunning(false);
    if (r.ok) setResult(r.data);
    else setError(r.error);
  }

  async function onCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyNote({ text: (m) => m.common.copied });
    } catch {
      setCopyNote({ text: (m) => m.common.copyFailed });
    }
  }

  const analysis = result?.analysis ?? null;
  const originalTokens = estimateTokens(analyzed);
  const optimizedTokens = analysis ? estimateTokens(analysis.optimizedPrompt) : 0;
  const diff = optimizedTokens - originalTokens;
  const live = estimateTokens(prompt);

  return (
    <>
      <PageHeader title={x.title} description={x.description} />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <form noValidate onSubmit={onAnalyze} className="space-y-4" aria-label={x.form}>
          <Card>
            <label htmlFor="an-prompt" className={label}>{x.label}</label>
            <textarea id="an-prompt" dir="auto" rows={12} value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={running} className={field} placeholder={x.placeholder} />
            <p className={hint}>{x.count(fmt(prompt.length), fmt(LIMITS.analyzePromptChars), fmt(live))}</p>
            <p className={hint}>{x.dataNote}</p>
          </Card>
          <Card>
            <label htmlFor="an-model" className={label}>{x.model}</label>
            <select id="an-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)} className={field}>
              {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ` ${t.common.recommended}` : ''}</option>))}
            </select>
            <p className={hint}>{t.common.oneRequestNote}</p>
          </Card>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={running || blockReason !== null}>{running ? x.running : x.button}</Button>
            <span className="text-sm text-subtle">{usage ? t.common.leftTodayBudget(remaining) : ''}</span>
            {blockReason && !running && <p className={`${hint} basis-full`}>{blockReason}</p>}
          </div>
        </form>

        <div className="min-w-0 space-y-4" aria-live="polite">
          {running && <Card><p className="text-sm text-muted">{t.common.waitNote(x.running)}</p></Card>}

          {error && <ErrorCard error={error} resend={x.buttonName} />}

          {result?.outcome === 'blocked' && (
            <>
              <Card role="alert" className="border-danger/40">
                <Badge tone="bad">{t.common.blocked}</Badge>
                <p className="mt-2 text-sm font-medium text-danger">{x.blocked}</p>
                <p className="mt-1 text-sm text-danger">
                  {x.blockedBy}{result.blockReason ? t.common.blockReason(result.blockReason) : ''}{result.finishReason ? t.common.finishReason(result.finishReason) : ''}{x.stillCounted}
                </p>
              </Card>
              <MetricsPanel metrics={result.metrics} title={x.usageTitle} />
            </>
          )}

          {result && analysis && result.overallScore !== null && (
            <>
              <Card aria-label={x.overallAria}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-strong">{x.overall}</h2>
                  <Badge tone="accent">{x.subjectiveScore}</Badge>
                </div>
                <p className="flex items-baseline gap-3">
                  <span data-testid="overall-score" className="text-5xl font-semibold text-strong">{result.overallScore}</span>
                  <span className="text-lg text-muted">/ 100 · {x.band[scoreBand(result.overallScore).label]}</span>
                </p>
                <p className={hint}>{x.overallNote(result.model)}</p>
              </Card>

              <Card aria-label={x.criteriaAria}>
                <h2 className={h2}>{x.criteria} <span className="text-sm font-normal text-subtle">{x.criteriaQualifier}</span></h2>
                <ul className="space-y-4">
                  {ANALYSIS_CRITERIA.map((c) => {
                    const s = analysis.scores[c];
                    return (
                      <li key={c}>
                        <div className="mb-1 flex items-baseline justify-between gap-3">
                          <span className="text-sm font-medium text-strong">{x.criterion[c]} <span className="font-normal text-subtle">· {x.weight(ANALYSIS_RUBRIC[c].weight)}</span></span>
                          <span className="text-sm text-strong">{s.score}/100</span>
                        </div>
                        <ScoreBar name={x.scoreAria(x.criterion[c])} score={s.score} />
                        <p dir="auto" className={hint}>{s.rationale}</p>
                      </li>
                    );
                  })}
                </ul>
              </Card>

              <BulletList title={x.strengths} items={analysis.strengths} empty={x.noneIdentified} />
              <BulletList title={x.weaknesses} items={analysis.weaknesses} empty={x.noneIdentified} />
              <BulletList title={x.missing} items={analysis.missingRequirements} empty={x.nothingMissing} />
              <BulletList title={x.recommendations} items={analysis.recommendations} empty={x.noChanges} />

              <Card aria-label={x.optimized}>
                <h2 className={h2}>{x.optimized}</h2>
                <pre data-testid="optimized-prompt" dir="auto" className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-fg">{analysis.optimizedPrompt}</pre>
                <p className={hint}><strong className="font-medium text-fg">{x.intent}</strong> <bdi>{analysis.intentNote}</bdi></p>
                <p className={hint}>{x.optimizedNote}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void onCopy(analysis.optimizedPrompt)}>{x.copyOptimized}</Button>
                  <Button size="sm" variant="secondary" onClick={() => navigate('/playground', { state: { userPrompt: analysis.optimizedPrompt } })}>{x.toPlayground}</Button>
                </div>
                {copyNote && <p role="status" className="mt-2 text-sm text-muted">{copyNote.text(t)}</p>}
                <div className="mt-3"><SaveToLibrary text={analysis.optimizedPrompt} defaultTitle={analyzed.slice(0, 60)} source="analyzer" /></div>
              </Card>

              <Card aria-label={x.sizeAria}>
                <h2 className={h2}>{x.size} <span className="text-sm font-normal text-subtle">{x.sizeQualifier}</span></h2>
                <dl className="text-sm">
                  <div className="flex justify-between border-b border-line py-2"><dt className="text-fg">{x.original}</dt><dd className="text-strong">{x.tokens(fmt(originalTokens))}</dd></div>
                  <div className="flex justify-between border-b border-line py-2"><dt className="text-fg">{x.optimized}</dt><dd className="text-strong">{x.tokens(fmt(optimizedTokens))}</dd></div>
                  <div className="flex justify-between py-2"><dt className="text-fg">{x.difference}</dt><dd className="text-strong">{x.tokens(`${diff > 0 ? '+' : ''}${fmt(diff)}`)}</dd></div>
                </dl>
                <p className={hint}>{x.sizeNote}</p>
              </Card>

              <MetricsPanel metrics={result.metrics} title={x.usageTitle} />
              {result.replayed && <p className={hint}>{t.common.replayed}</p>}
            </>
          )}

          {!running && !error && !result && (
            <Card className="border-dashed">
              <p className="text-sm text-muted">{x.empty}</p>
              <p className={hint}>
                {x.rubric(ANALYSIS_CRITERIA.map((c) => `${x.criterion[c]} ${ANALYSIS_RUBRIC[c].weight}%`).join(', '))} <Link to="/playground" className="underline">{t.shell.nav.playground}</Link>.
              </p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
