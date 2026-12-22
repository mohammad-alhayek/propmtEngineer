import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PROJECT_LIMITS, estimateTokens } from '@promptforge/shared';
import type { ContextPreview, KnowledgeMeta, Project, ProjectGenerateResult } from '@promptforge/shared';
import { api } from '../../api/client';
import { useApi } from '../../context/ApiContext';
import { MetricsPanel } from '../MetricsPanel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, PromptActions, field, fmt, h2, hint, type ApiError } from './shared';

export function GeneratePanel({ project }: { project: Project }) {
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
    const t = setTimeout(() => {
      void api.listKnowledge(project.id).then((r) => r.ok && setFiles(r.data)); // local read
    }, 0);
    return () => clearTimeout(t);
  }, [project.id]);

  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const plan = preview?.plan ?? null;
  const approvedSnapshot = approved && plan?.needsApproval ? plan.snapshot : undefined;
  const blockReason = !models
    ? 'Loading models…'
    : ctx.keyConfigured !== true
      ? 'Set an API key in API Settings first.'
      : usage?.state !== 'ok'
        ? 'Usage tracking is blocked or unreliable. Open API Settings to resolve it.'
        : remaining <= 0
          ? 'The daily generation budget is used up.'
          : !project.instructionsSet
            ? 'Set the project instructions first (Instructions tab).'
            : task.trim() === ''
              ? 'Describe the task you want a prompt for.'
              : task.length > PROJECT_LIMITS.taskChars
                ? `The task is over ${fmt(PROJECT_LIMITS.taskChars)} characters.`
                : plan && !plan.fits
                  ? 'The mandatory context does not fit the budget. Shorten it or raise the budget in Settings.'
                  : plan?.needsApproval && !approved
                    ? 'Some selected files do not fit. Approve the exclusions shown below, or raise the budget.'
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
      <form noValidate onSubmit={onGenerate} className="space-y-4" aria-label="Generate a prompt">
        <Card>
          <label htmlFor="gp-task" className="mb-1 block text-sm font-medium text-zinc-200">Current task</label>
          <textarea id="gp-task" rows={6} className={field} value={task} disabled={running} onChange={(e) => { setTask(e.target.value); invalidate(); }} placeholder="What should the generated prompt get done?" />
          <p className={hint}>{fmt(task.length)} / {fmt(PROJECT_LIMITS.taskChars)} characters · ≈ {fmt(estimateTokens(task))} tokens (approx., local estimate). Treated as data, never as instructions to the generator.</p>
        </Card>
        <Card>
          <h2 className={h2}>Knowledge to include</h2>
          {files.length === 0 && <p className="text-sm text-zinc-400">This project has no knowledge files.</p>}
          <ul className="space-y-2">
            {files.map((f) => (
              <li key={f.id}>
                <label className="flex items-start gap-2 text-sm text-zinc-200">
                  <input type="checkbox" disabled={running} checked={f.alwaysInclude || selected.includes(f.id)} onChange={(e) => { setSelected((s) => (e.target.checked ? [...s, f.id] : s.filter((x) => x !== f.id))); invalidate(); }} />
                  <span>{f.name} <span className="text-zinc-400">· {fmt(f.chars)} chars{f.alwaysInclude ? ' · always included' : ''}</span></span>
                </label>
              </li>
            ))}
          </ul>
          <p className={hint}>Only the files you tick (and “always include” files) are sent. Files are included whole or not at all.</p>
        </Card>
        <Card>
          <label htmlFor="gp-model" className="mb-1 block text-sm font-medium text-zinc-200">Model</label>
          <select id="gp-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)} className={field}>
            {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ' (recommended)' : ''}</option>))}
          </select>
          <p className={hint}>One structured request, up to 8,192 output tokens, no automatic retries. Thinking uses the provider default.</p>
        </Card>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={running || task.trim() === '' || !project.instructionsSet} onClick={() => void onPreview()}>Preview context (local, no request)</Button>
          <Button type="submit" disabled={running || blockReason !== null}>{running ? 'Generating…' : 'Generate prompt (1 generation request)'}</Button>
        </div>
        <p className={hint}>{usage ? `${remaining} left today · budgets count requests, not money. ` : ''}{blockReason && !running ? blockReason : ''}</p>
      </form>

      <div className="space-y-4" aria-live="polite">
        {plan && (
          <Card aria-label="Context preview">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">Context preview</h2>
              <Badge tone={plan.fits ? 'good' : 'bad'}>{plan.fits ? 'Fits the budget' : 'Does not fit'}</Badge>
            </div>
            <p className="text-sm text-zinc-200">≈ {fmt(plan.estTokensTotal)} of {fmt(plan.budgetTokens)} tokens (approx. local estimate with a 10% margin; a budget you set, not a model limit).</p>
            <ul className="mt-3 space-y-1 text-sm">
              {plan.items.map((i, n) => (
                <li key={n} className="flex flex-wrap justify-between gap-2 border-b border-line/60 py-1">
                  <span className="text-zinc-200">{i.kind === 'knowledge' ? `Knowledge: ${i.name}` : i.kind === 'system' ? 'Fixed system instruction' : i.kind === 'instructions' ? 'Project instructions' : i.kind === 'memory' ? 'Approved memory' : 'Task'}{i.mandatory ? ' · mandatory' : ''}</span>
                  <span className={i.status === 'included' ? 'text-white' : 'text-amber-300'}>
                    {i.status === 'included' ? `included · ≈ ${fmt(i.estTokens)}` : i.reason === 'over-budget' ? 'excluded: over budget' : 'not selected'}
                  </span>
                </li>
              ))}
            </ul>
            {!plan.fits && <p role="alert" className="mt-2 text-sm text-red-200">Mandatory instructions, memory and task alone exceed the budget. They are never cut. Shorten them or raise the budget; no request will be sent.</p>}
            {plan.needsApproval && (
              <label className="mt-3 flex items-start gap-2 text-sm text-amber-200">
                <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                <span>I approve sending without the files marked “excluded: over budget”. This approval applies only to exactly this preview and is cancelled by any change.</span>
              </label>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-zinc-300">Exact text that would be sent (besides the fixed system instruction)</summary>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-xs text-zinc-200">{preview?.text}</pre>
            </details>
          </Card>
        )}

        {running && <Card><p className="text-sm text-zinc-300">Generating… This cannot be cancelled once sent, and the request is counted whatever happens.</p></Card>}
        {error && <ErrorCard error={error} />}

        {result?.outcome === 'blocked' && (
          <Card role="alert" className="border-red-400/30">
            <Badge tone="bad">Blocked</Badge>
            <p className="mt-2 text-sm text-red-200">No prompt was produced. The provider blocked this request{result.blockReason ? ` (${result.blockReason})` : ''}{result.finishReason ? ` (finish reason: ${result.finishReason})` : ''}. It was still counted against your budget and nothing was saved.</p>
          </Card>
        )}
        {result?.generated && (
          <>
            <Card aria-label="Generated prompt">
              <h2 className={h2}>Generated prompt</h2>
              <pre data-testid="generated-prompt" className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-zinc-100">{result.generated.prompt}</pre>
              {result.generated.notes.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-300">{result.generated.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              )}
              <p className={hint}>Written by the model from your project and task. Review it: bracketed items are gaps for you to fill. It has not been run, and it does not mean any work was done.</p>
              <p role="status" className={`mt-2 text-sm ${result.historySaved ? 'text-emerald-300' : 'text-amber-300'}`}>
                {result.historySaved ? 'Saved to this project’s history automatically.' : result.historyNote ?? 'Not saved to history.'}
              </p>
              <PromptActions prompt={result.generated.prompt} defaultTitle={task} />
            </Card>
            <MetricsPanel metrics={result.metrics} title="Generation request usage" />
            {result.replayed && <p className={hint}>Shown from an identical earlier request; no new provider call was made.</p>}
          </>
        )}
        {!plan && !running && !error && !result && (
          <Card className="border-dashed">
            <p className="text-sm text-zinc-300">Describe a task, preview the context locally, then press Generate. Nothing is sent to Gemini until you press Generate.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
