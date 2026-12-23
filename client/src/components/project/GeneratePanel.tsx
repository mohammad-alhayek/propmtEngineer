import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PROJECT_LIMITS, estimateTokens } from '@promptforge/shared';
import type { ContextPreview, KnowledgeMeta, Project, ProjectGenerateResult } from '@promptforge/shared';
import { useI18n } from '../../i18n';
import { api } from '../../api/client';
import { useApi } from '../../context/ApiContext';
import { localize } from '../../lib/errors';
import { MetricsPanel } from '../MetricsPanel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, PromptActions, field, fmt, h2, hint, label, type ApiError } from './shared';

export function GeneratePanel({ project }: { project: Project }) {
  const { t } = useI18n();
  const x = t.generate;
  const ctx = useApi();
  const { models, usage } = ctx;
  const [files, setFiles] = useState<KnowledgeMeta[]>([]);
  const [task, setTask] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [modelId, setModelId] = useState<string | null>(null);
  const [preview, setPreview] = useState<ContextPreview | null>(null);
  const [approved, setApproved] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ProjectGenerateResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      void api.listKnowledge(project.id).then((r) => r.ok && setFiles(r.data)); // local read
    }, 0);
    return () => clearTimeout(timer);
  }, [project.id]);

  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const plan = preview?.plan ?? null;
  const approvedSnapshot = approved && plan?.needsApproval ? plan.snapshot : undefined;
  const blockReason = !models
    ? t.common.loadingModels
    : ctx.keyConfigured !== true
      ? t.common.setKeyFirst
      : usage?.state !== 'ok'
        ? t.common.usageBlocked
        : remaining <= 0
          ? t.common.budgetUsedUp
          : !project.instructionsSet
            ? x.needInstructions
            : task.trim() === ''
              ? x.needTask
              : task.length > PROJECT_LIMITS.taskChars
                ? x.taskTooLong(fmt(PROJECT_LIMITS.taskChars))
                : plan && !plan.fits
                  ? x.doesNotFit
                  : plan?.needsApproval && !approved
                    ? x.needApproval
                    : null;

  // Any change to what would be sent invalidates the preview and its approval (the server enforces this too).
  function invalidate() {
    setPreview(null);
    setApproved(false);
    setResult(null);
  }

  async function onPreview() {
    setError(null);
    setApproved(false);
    const r = await api.previewContext(project.id, { task, knowledgeIds: selected }); // local only
    if (r.ok) setPreview(r.data);
    else {
      setPreview(null);
      setError(r.error);
    }
  }

  async function onGenerate(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || running || blockReason || !model) return;
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setResult(null);
    // A fresh id per click: pressing Generate again is a new, deliberate request. No automatic retry.
    const r = await ctx.generateProjectPrompt(project.id, {
      requestId: crypto.randomUUID(),
      model: model.id,
      task,
      knowledgeIds: selected,
      ...(approvedSnapshot ? { acceptedSnapshot: approvedSnapshot } : {}),
    });
    inFlight.current = false;
    setRunning(false);
    if (r.ok) setResult(r.data);
    else {
      setError(r.error);
      if (r.error.code === 'CONFLICT' || r.error.code === 'CONTEXT_TOO_LARGE') {
        setApproved(false);
        setPreview(null);
      }
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <form noValidate onSubmit={onGenerate} className="space-y-4" aria-label={x.form}>
        <Card>
          <label htmlFor="gp-task" className={label}>{x.task}</label>
          <textarea id="gp-task" dir="auto" rows={6} className={field} value={task} disabled={running} onChange={(e) => { setTask(e.target.value); invalidate(); }} placeholder={x.taskPlaceholder} />
          <p className={hint}>{x.taskHint(fmt(task.length), fmt(PROJECT_LIMITS.taskChars), fmt(estimateTokens(task)))}</p>
        </Card>
        <Card>
          <h2 className={h2}>{x.knowledge}</h2>
          {files.length === 0 && <p className="text-sm text-subtle">{x.noKnowledge}</p>}
          <ul className="space-y-2">
            {files.map((f) => (
              <li key={f.id}>
                <label className="flex items-start gap-2 text-sm text-fg">
                  <input type="checkbox" disabled={running} checked={f.alwaysInclude || selected.includes(f.id)} onChange={(e) => { setSelected((s) => (e.target.checked ? [...s, f.id] : s.filter((x) => x !== f.id))); invalidate(); }} />
                  <span><bdi>{f.name}</bdi> <span className="text-subtle">· {x.chars(fmt(f.chars))}{f.alwaysInclude ? ` · ${x.alwaysIncluded}` : ''}</span></span>
                </label>
              </li>
            ))}
          </ul>
          <p className={hint}>{x.onlyTicked}</p>
        </Card>
        <Card>
          <label htmlFor="gp-model" className={label}>{t.common.model}</label>
          <select id="gp-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)} className={field}>
            {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ` ${t.common.recommended}` : ''}</option>))}
          </select>
          <p className={hint}>{t.common.oneRequestNote}</p>
        </Card>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={running || task.trim() === '' || !project.instructionsSet} onClick={() => void onPreview()}>{x.previewButton}</Button>
          <Button type="submit" disabled={running || blockReason !== null}>{running ? x.running : x.button}</Button>
        </div>
        <p className={hint}>{usage ? `${t.common.leftTodayBudget(remaining)}. ` : ''}{blockReason && !running ? blockReason : ''}</p>
      </form>

      <div className="space-y-4" aria-live="polite">
        {plan && (
          <Card aria-label={x.preview}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-strong">{x.preview}</h2>
              <Badge tone={plan.fits ? 'good' : 'bad'}>{plan.fits ? x.fits : x.notFits}</Badge>
            </div>
            <p className="text-sm text-fg">{x.total(fmt(plan.estTokensTotal), fmt(plan.budgetTokens))}</p>
            <ul className="mt-3 space-y-1 text-sm">
              {plan.items.map((i, n) => (
                <li key={n} className="flex flex-wrap justify-between gap-2 border-b border-line py-1">
                  <span className="text-fg">{i.kind === 'knowledge' ? x.knowledgeItem(i.name ?? '') : x.kind[i.kind]}{i.mandatory ? ` · ${x.mandatory}` : ''}</span>
                  <span className={i.status === 'included' ? 'text-strong' : 'text-warning'}>
                    {i.status === 'included' ? x.included(fmt(i.estTokens)) : i.reason === 'over-budget' ? x.overBudget : x.notSelected}
                  </span>
                </li>
              ))}
            </ul>
            {!plan.fits && <p role="alert" className="mt-2 text-sm text-danger">{x.mandatoryTooBig}</p>}
            {plan.needsApproval && (
              <label className="mt-3 flex items-start gap-2 text-sm text-warning">
                <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                <span>{x.approve}</span>
              </label>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-muted">{x.exactText}</summary>
              <pre dir="auto" className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-xs text-fg">{preview?.text}</pre>
            </details>
          </Card>
        )}

        {running && <Card><p className="text-sm text-muted">{t.common.waitNote(x.running)}</p></Card>}
        {error && <ErrorCard error={error} />}

        {result?.outcome === 'blocked' && (
          <Card role="alert" className="border-danger/40">
            <Badge tone="bad">{t.common.blocked}</Badge>
            <p className="mt-2 text-sm text-danger">{x.blocked}{result.blockReason ? ` (${result.blockReason})` : ''}{result.finishReason ? t.common.finishReason(result.finishReason) : ''}{x.blockedTail}</p>
          </Card>
        )}
        {result?.generated && (
          <>
            <Card aria-label={x.result}>
              <h2 className={h2}>{x.result}</h2>
              <pre data-testid="generated-prompt" dir="auto" className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-fg">{result.generated.prompt}</pre>
              {result.generated.notes.length > 0 && (
                <ul dir="auto" className="mt-2 list-disc space-y-1 ps-5 text-sm text-muted">{result.generated.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              )}
              <p className={hint}>{x.reviewNote}</p>
              <p role="status" className={`mt-2 text-sm ${result.historySaved ? 'text-success' : 'text-warning'}`}>
                {result.historySaved ? x.saved : result.historyNote ? localize(t, result.historyNote, x.notSaved) : x.notSaved}
              </p>
              <PromptActions prompt={result.generated.prompt} defaultTitle={task} />
            </Card>
            <MetricsPanel metrics={result.metrics} title={x.usageTitle} />
            {result.replayed && <p className={hint}>{t.common.replayed}</p>}
          </>
        )}
        {!plan && !running && !error && !result && (
          <Card className="border-dashed">
            <p className="text-sm text-muted">{x.empty}</p>
          </Card>
        )}
      </div>
    </div>
  );
}
