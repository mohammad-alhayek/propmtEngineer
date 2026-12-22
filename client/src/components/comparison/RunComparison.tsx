import { useRef, useState } from 'react';
import type { CompareRunResult, GenerateResult, SideRun } from '@promptforge/shared';
import { useApi } from '../../context/ApiContext';
import { NO_CHECKS, fmtNum, fmtPct, pctDiff, runChecks, type OutputChecks } from '../../lib/compare';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { MetricsPanel } from '../MetricsPanel';
import { ErrorCard, field, hint, h2, type ApiError } from '../project/shared';

const costText = (n: number | null) => (n === null ? 'N/A' : `$${n.toFixed(6)} (Estimated)`);

function SideCard({ label, side, checks }: { label: 'A' | 'B'; side: SideRun; checks: OutputChecks }) {
  if (!side.ok) {
    return (
      <Card role="alert" className="border-red-400/30" aria-label={`Prompt ${label} result`}>
        <Badge tone="bad">Prompt {label} failed</Badge>
        <p className="mt-2 text-sm text-red-200">{side.error.message}</p>
        <p className="mt-1 text-xs text-zinc-300">Not retried automatically. If the request reached the provider it was counted against your budget.</p>
      </Card>
    );
  }
  const r = side.result;
  const results = runChecks(r.responseText, checks);
  return (
    <div className="space-y-3">
      <Card aria-label={`Prompt ${label} result`}>
        <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">Output of prompt {label}</h2>{r.outcome !== 'completed' && <Badge tone="warn">{r.outcome}</Badge>}</div>
        {r.outcome === 'blocked' ? <p className="text-sm text-red-200">The provider blocked this request. No output.</p> : <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-zinc-100">{r.responseText}</pre>}
        {results.length > 0 && (
          <ul aria-label={`Checks for prompt ${label}`} className="mt-2 space-y-1 text-sm">
            {results.map((c) => <li key={c.label} className={c.pass ? 'text-emerald-300' : 'text-red-300'}>{c.pass ? 'Pass' : 'Fail'}: {c.label}</li>)}
          </ul>
        )}
      </Card>
      <MetricsPanel metrics={r.metrics} title={`Prompt ${label} usage`} />
    </div>
  );
}

function Differences({ a, b }: { a: GenerateResult; b: GenerateResult }) {
  const rows: [string, number | null, number | null, (n: number | null) => string][] = [
    ['Latency (measured)', a.metrics.latencyMs, b.metrics.latencyMs, (n) => (n === null ? 'N/A' : `${fmtNum(n)} ms`)],
    ['Prompt tokens (provider-reported)', a.metrics.promptTokens, b.metrics.promptTokens, fmtNum],
    ['Output tokens (provider-reported)', a.metrics.outputTokens, b.metrics.outputTokens, fmtNum],
    ['Total tokens (provider-reported)', a.metrics.totalTokens, b.metrics.totalTokens, fmtNum],
    ['Cost (Estimated)', a.metrics.estimatedCostUsd, b.metrics.estimatedCostUsd, costText],
  ];
  return (
    <Card aria-label="Differences">
      <h2 className={h2}>Differences (B vs A)</h2>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-zinc-400"><th scope="col" className="py-1 font-medium">Metric</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Difference</th></tr></thead>
        <tbody>{rows.map(([l, x, y, f]) => <tr key={l} className="border-t border-line/60 text-zinc-100"><th scope="row" className="py-1.5 text-left font-normal text-zinc-200">{l}</th><td>{f(x)}</td><td>{f(y)}</td><td>{fmtPct(pctDiff(x, y))}</td></tr>)}</tbody>
      </table>
      <p className={hint}>One run each is a single sample, not a benchmark. No winner is declared from speed, tokens or cost: a faster or cheaper answer is not necessarily a better one.</p>
    </Card>
  );
}

export function RunComparison({ a, b }: { a: string; b: string }) {
  const ctx = useApi();
  const { models, usage } = ctx;
  const [modelId, setModelId] = useState<string | null>(null);
  const [system, setSystem] = useState('');
  const [temperature, setTemperature] = useState('1');
  const [topP, setTopP] = useState('0.95');
  const [maxTokens, setMaxTokens] = useState<string | null>(null);
  const [checks, setChecks] = useState<OutputChecks>(NO_CHECKS);
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CompareRunResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const inFlight = useRef(false);
  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const maxOut = Number(maxTokens ?? usage?.settings.defaultMaxOutputTokens ?? 1024);
  const t = Number(temperature);
  const p = Number(topP);
  const settingsOk = Number.isFinite(t) && t >= 0 && t <= 2 && Number.isFinite(p) && p >= 0 && p <= 1 && Number.isInteger(maxOut) && maxOut >= 1 && !!model && maxOut <= model.outputTokenLimit;
  const blockReason = !models ? 'Loading models…' : ctx.keyConfigured !== true ? 'Set an API key in API Settings first.' : usage?.state !== 'ok' ? 'Usage tracking is blocked or unreliable. Open API Settings to resolve it.' : remaining < 2 ? 'Both runs need 2 generation requests and fewer than 2 are left today.' : a.trim() === '' || b.trim() === '' ? 'Both prompts need text.' : !settingsOk ? 'Check the settings: temperature 0–2, top P 0–1, a valid max output tokens.' : !confirm ? 'Tick the confirmation to enable the run.' : null;

  async function onRun() {
    if (inFlight.current || running || blockReason || !model) return;
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setResult(null);
    const sys = system.trim() === '' ? {} : { systemPrompt: system };
    const r = await ctx.compareRun({
      requestId: crypto.randomUUID(),
      config: { model: model.id, temperature: t, topP: p, maxOutputTokens: maxOut },
      a: { userPrompt: a, ...sys },
      b: { userPrompt: b, ...sys },
      confirm: true,
    });
    inFlight.current = false;
    setRunning(false);
    setConfirm(false);
    if (r.ok) setResult(r.data);
    else setError(r.error);
  }

  const [sa, sb] = result?.sides ?? [null, null];
  return (
    <div className="space-y-4" aria-label="Execution comparison">
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">Run both prompts</h2><Badge tone="warn">Optional · 2 generation requests</Badge></div>
        <p className="text-sm text-zinc-300">Both prompts are sent to Gemini and executed once each, with the identical model and settings below. Both requests are reserved before either is sent. If one fails, the other still runs and nothing is retried.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="run-model" className="mb-1 block text-sm font-medium text-zinc-200">Model (same for both)</label><select id="run-model" className={field} value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)}>{models?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></div>
          <div><label htmlFor="run-max" className="mb-1 block text-sm font-medium text-zinc-200">Max output tokens</label><input id="run-max" className={field} inputMode="numeric" value={maxTokens ?? String(usage?.settings.defaultMaxOutputTokens ?? 1024)} disabled={running} onChange={(e) => setMaxTokens(e.target.value)} /></div>
          <div><label htmlFor="run-temp" className="mb-1 block text-sm font-medium text-zinc-200">Temperature</label><input id="run-temp" className={field} inputMode="decimal" value={temperature} disabled={running || model?.samplingIgnored === true} onChange={(e) => setTemperature(e.target.value)} /></div>
          <div><label htmlFor="run-topp" className="mb-1 block text-sm font-medium text-zinc-200">Top P</label><input id="run-topp" className={field} inputMode="decimal" value={topP} disabled={running || model?.samplingIgnored === true} onChange={(e) => setTopP(e.target.value)} /></div>
        </div>
        {model?.samplingIgnored === true && <p className={hint}>This model ignores temperature and top P; they are not sent.</p>}
        <label htmlFor="run-system" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Shared system prompt (optional, same for both)</label>
        <textarea id="run-system" rows={2} className={field} value={system} disabled={running} onChange={(e) => setSystem(e.target.value)} />
        <fieldset className="mt-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-medium text-zinc-200">Deterministic output checks (local, no AI)</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="chk-contains" className="mb-1 block text-xs text-zinc-300">Output contains</label><input id="chk-contains" className={field} value={checks.contains} onChange={(e) => setChecks({ ...checks, contains: e.target.value })} /></div>
            <div><label htmlFor="chk-excludes" className="mb-1 block text-xs text-zinc-300">Output does not contain</label><input id="chk-excludes" className={field} value={checks.excludes} onChange={(e) => setChecks({ ...checks, excludes: e.target.value })} /></div>
            <div><label htmlFor="chk-max" className="mb-1 block text-xs text-zinc-300">Maximum characters</label><input id="chk-max" className={field} inputMode="numeric" value={checks.maxChars ?? ''} onChange={(e) => setChecks({ ...checks, maxChars: e.target.value.trim() === '' || !Number.isFinite(Number(e.target.value)) ? null : Number(e.target.value) })} /></div>
            <label className="flex items-center gap-2 pt-5 text-sm text-zinc-200"><input type="checkbox" checked={checks.validJson} onChange={(e) => setChecks({ ...checks, validJson: e.target.checked })} />Output is valid JSON</label>
          </div>
        </fieldset>
        <label className="mt-3 flex items-start gap-2 text-sm text-zinc-200"><input type="checkbox" checked={confirm} disabled={running} onChange={(e) => setConfirm(e.target.checked)} /><span>I confirm sending both prompts to Gemini and running them (2 generation requests, counted against today’s budget).</span></label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button disabled={running || blockReason !== null} onClick={() => void onRun()}>{running ? 'Running both…' : 'Run both prompts (2 generation requests)'}</Button>
          <span className="text-sm text-zinc-400">{usage ? `${remaining} left today` : ''}</span>
        </div>
        {blockReason && !running && <p className={hint}>{blockReason}</p>}
        <p className={hint}>Token estimates elsewhere on this page are local approximations. The figures below the run are provider-reported or measured, and cost is an estimate.</p>
      </Card>
      {running && <Card><p className="text-sm text-zinc-300">Running both prompts… This cannot be cancelled once sent.</p></Card>}
      {error && <ErrorCard error={error} />}
      {result && sa && sb && (
        <>
          {result.status !== 'complete' && <Card role="status"><Badge tone="warn">{result.status === 'partial' ? 'Partial result' : 'Both runs failed'}</Badge><p className="mt-2 text-sm text-zinc-200">{result.status === 'partial' ? 'One prompt failed; the other result is kept. Nothing was retried.' : 'Neither prompt produced a result. Nothing was retried.'}</p></Card>}
          <div className="grid gap-4 md:grid-cols-2"><SideCard label="A" side={sa} checks={checks} /><SideCard label="B" side={sb} checks={checks} /></div>
          {sa.ok && sb.ok && <Differences a={sa.result} b={sb.result} />}
        </>
      )}
    </div>
  );
}
