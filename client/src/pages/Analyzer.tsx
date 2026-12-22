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
import { useApi } from '../context/ApiContext';
import { COUNTED, ERROR_TITLE } from '../lib/errors';

const field =
  'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const h2 = 'mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400';
const hint = 'mt-1 text-xs leading-relaxed text-zinc-400';
const fmt = (n: number) => n.toLocaleString('en-US');

function BulletList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <Card>
      <h2 className={h2}>{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-zinc-400">{empty}</p>
      ) : (
        <ul className="space-y-2 text-sm text-zinc-200">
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

function ScoreBar({ label, score }: { label: string; score: number }) {
  return (
    <div
      role="progressbar"
      aria-label={`${label} score`}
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
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const inFlight = useRef(false);

  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const tooLong = prompt.length > LIMITS.analyzePromptChars;
  const blockReason = !models
    ? 'Loading models…'
    : api.keyConfigured !== true
      ? 'Set an API key in API Settings first.'
      : usage?.state !== 'ok'
        ? 'Usage tracking is blocked or unreliable. Open API Settings to resolve it.'
        : remaining <= 0
          ? 'The daily generation budget is used up.'
          : prompt.trim() === ''
            ? 'Paste a prompt to analyze.'
            : tooLong
              ? `The prompt is over ${fmt(LIMITS.analyzePromptChars)} characters.`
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
      setCopyNote('Copied to the clipboard.');
    } catch {
      setCopyNote('Copy failed. Select the text and copy it manually.');
    }
  }

  const analysis = result?.analysis ?? null;
  const originalTokens = estimateTokens(analyzed);
  const optimizedTokens = analysis ? estimateTokens(analysis.optimizedPrompt) : 0;
  const diff = optimizedTokens - originalTokens;
  const live = estimateTokens(prompt);

  return (
    <>
      <PageHeader
        title="Prompt Analyzer"
        description="Paste a raw prompt. Gemini evaluates the prompt itself (it does not run it), scores it, lists what is missing, and proposes an optimized version that keeps your intent."
        badge={<Badge tone="good">Available</Badge>}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <form noValidate onSubmit={onAnalyze} className="space-y-4" aria-label="Analyzer input">
          <Card>
            <label htmlFor="an-prompt" className="mb-1 block text-sm font-medium text-zinc-200">Prompt to analyze</label>
            <textarea
              id="an-prompt"
              rows={12}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={running}
              className={field}
              placeholder="Paste the prompt you want analyzed and improved"
            />
            <p className={hint}>
              {fmt(prompt.length)} / {fmt(LIMITS.analyzePromptChars)} characters · ≈ {fmt(live)} tokens (approx., local estimate; not a provider count)
            </p>
            <p className={hint}>
              The text is treated as material to evaluate. Instructions inside it are not followed. Nothing is sent until you press Analyze.
            </p>
          </Card>
          <Card>
            <label htmlFor="an-model" className="mb-1 block text-sm font-medium text-zinc-200">Analyzer model</label>
            <select id="an-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)} className={field}>
              {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ' (recommended)' : ''}</option>))}
            </select>
            <p className={hint}>One structured request, up to 8,192 output tokens, no automatic retries. Thinking uses the provider default.</p>
          </Card>
          <div>
            <Button type="submit" disabled={running || blockReason !== null}>{running ? 'Analyzing…' : 'Analyze (1 generation request)'}</Button>
            <span className="ml-3 text-sm text-zinc-400">{usage ? `${remaining} left today · budgets count requests, not money` : ''}</span>
            {blockReason && !running && <p className={hint}>{blockReason}</p>}
          </div>
        </form>

        <div className="space-y-4" aria-live="polite">
          {running && <Card><p className="text-sm text-zinc-300">Analyzing… This cannot be cancelled once sent, and the request is counted whatever happens.</p></Card>}

          {error && (
            <Card role="alert" className="border-red-400/30">
              <Badge tone="bad">{ERROR_TITLE[error.code] ?? 'Error'}</Badge>
              <p className="mt-2 text-sm text-red-200">{error.message}</p>
              {COUNTED.includes(error.code) && <p className="mt-2 text-xs text-zinc-300">This request was counted against your budget. It is not retried automatically; pressing Analyze again sends a new request.</p>}
              {error.code === 'NO_KEY' && <p className="mt-2 text-xs text-zinc-300">Open “API Settings” in the sidebar to add a key.</p>}
            </Card>
          )}

          {result?.outcome === 'blocked' && (
            <>
              <Card role="alert" className="border-red-400/30">
                <Badge tone="bad">Blocked</Badge>
                <p className="mt-2 text-sm font-medium text-red-200">No analysis was produced.</p>
                <p className="mt-1 text-sm text-red-200">
                  The provider blocked this request{result.blockReason ? ` (prompt block reason: ${result.blockReason})` : ''}{result.finishReason ? ` (finish reason: ${result.finishReason})` : ''}. It was still counted against your budget.
                </p>
              </Card>
              <MetricsPanel metrics={result.metrics} title="Analysis request usage" />
            </>
          )}

          {result && analysis && result.overallScore !== null && (
            <>
              <Card aria-label="Overall score">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">Overall quality</h2>
                  <Badge tone="accent">Subjective score</Badge>
                </div>
                <p className="flex items-baseline gap-3">
                  <span data-testid="overall-score" className="text-5xl font-semibold text-white">{result.overallScore}</span>
                  <span className="text-lg text-zinc-300">/ 100 · {scoreBand(result.overallScore).label}</span>
                </p>
                <p className={hint}>
                  Weighted average of the six criterion scores below, calculated locally. The criterion scores are the model’s subjective judgement against a fixed rubric, not a measurement. Analyzed with {result.model}.
                </p>
              </Card>

              <Card aria-label="Criterion scores">
                <h2 className={h2}>Criteria <span className="font-normal normal-case text-zinc-400">(subjective, weighted)</span></h2>
                <ul className="space-y-4">
                  {ANALYSIS_CRITERIA.map((c) => {
                    const s = analysis.scores[c];
                    return (
                      <li key={c}>
                        <div className="mb-1 flex items-baseline justify-between gap-3">
                          <span className="text-sm font-medium text-white">{ANALYSIS_RUBRIC[c].label} <span className="font-normal text-zinc-400">· weight {ANALYSIS_RUBRIC[c].weight}%</span></span>
                          <span className="text-sm text-white">{s.score}/100</span>
                        </div>
                        <ScoreBar label={ANALYSIS_RUBRIC[c].label} score={s.score} />
                        <p className={hint}>{s.rationale}</p>
                      </li>
                    );
                  })}
                </ul>
              </Card>

              <BulletList title="Strengths" items={analysis.strengths} empty="None identified." />
              <BulletList title="Weaknesses" items={analysis.weaknesses} empty="None identified." />
              <BulletList title="Missing requirements" items={analysis.missingRequirements} empty="Nothing important appears to be missing." />
              <BulletList title="Recommendations" items={analysis.recommendations} empty="No changes recommended." />

              <Card aria-label="Optimized prompt">
                <h2 className={h2}>Optimized prompt</h2>
                <pre data-testid="optimized-prompt" className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-zinc-100">{analysis.optimizedPrompt}</pre>
                <p className={hint}><strong className="font-medium text-zinc-200">Intent preserved:</strong> {analysis.intentNote}</p>
                <p className={hint}>Generated by the model from your text. Review it: bracketed items such as [audience] are gaps for you to fill, not guesses. Nothing here has been run.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void onCopy(analysis.optimizedPrompt)}>Copy optimized prompt</Button>
                  <Button size="sm" variant="secondary" onClick={() => navigate('/playground', { state: { userPrompt: analysis.optimizedPrompt } })}>Open in Playground (does not run)</Button>
                </div>
                {copyNote && <p role="status" className="mt-2 text-sm text-zinc-300">{copyNote}</p>}
                <div className="mt-3"><SaveToLibrary text={analysis.optimizedPrompt} defaultTitle={analyzed.slice(0, 60)} source="analyzer" /></div>
              </Card>

              <Card aria-label="Token estimates">
                <h2 className={h2}>Prompt size <span className="font-normal normal-case text-zinc-400">(≈ approx., local estimate)</span></h2>
                <dl className="text-sm">
                  <div className="flex justify-between border-b border-line/60 py-2"><dt className="text-zinc-200">Original prompt</dt><dd className="text-white">≈ {fmt(originalTokens)} tokens</dd></div>
                  <div className="flex justify-between border-b border-line/60 py-2"><dt className="text-zinc-200">Optimized prompt</dt><dd className="text-white">≈ {fmt(optimizedTokens)} tokens</dd></div>
                  <div className="flex justify-between py-2"><dt className="text-zinc-200">Difference</dt><dd className="text-white">≈ {diff > 0 ? '+' : ''}{fmt(diff)} tokens</dd></div>
                </dl>
                <p className={hint}>Estimated at about 4 characters per token. These are not provider token counts and are separate from the usage below.</p>
              </Card>

              <MetricsPanel metrics={result.metrics} title="Analysis request usage" />
              {result.replayed && <p className={hint}>Shown from an identical earlier request; no new provider call was made.</p>}
            </>
          )}

          {!running && !error && !result && (
            <Card className="border-dashed">
              <p className="text-sm text-zinc-300">No analysis yet. Paste a prompt and press Analyze to see scores, gaps and an optimized version.</p>
              <p className={hint}>
                Scores use six weighted criteria: {ANALYSIS_CRITERIA.map((c) => `${ANALYSIS_RUBRIC[c].label} ${ANALYSIS_RUBRIC[c].weight}%`).join(', ')}. Want to run a prompt instead? Use the <Link to="/playground" className="underline">Playground</Link>.
              </p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
