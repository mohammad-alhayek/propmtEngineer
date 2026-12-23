import { useRef, useState } from 'react';
import type { CompareRunResult, GenerateResult, SideRun } from '@promptforge/shared';
import { useApi } from '../../context/ApiContext';
import { useI18n } from '../../i18n';
import { errorText, localize } from '../../lib/errors';
import { NO_CHECKS, fmtNum, fmtPct, pctDiff, runChecks, type OutputChecks } from '../../lib/compare';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { MetricsPanel } from '../MetricsPanel';
import { ErrorCard, field, hint, h2, label, type ApiError } from '../project/shared';

function SideCard({ label: side_, side, checks }: { label: 'A' | 'B'; side: SideRun; checks: OutputChecks }) {
  const { t } = useI18n();
  const x = t.comparison.run;
  if (!side.ok) {
    return (
      <Card role="alert" className="border-danger/40" aria-label={x.resultAria(side_)}>
        <Badge tone="bad">{x.failed(side_)}</Badge>
        <p className="mt-2 text-sm text-danger">{errorText(t, side.error)}</p>
        <p className="mt-1 text-xs text-muted">{x.notRetried}</p>
      </Card>
    );
  }
  const r = side.result;
  const results = runChecks(r.responseText, checks);
  return (
    <div className="min-w-0 space-y-3">
      <Card aria-label={x.resultAria(side_)}>
        <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-strong">{x.output(side_)}</h2>{r.outcome !== 'completed' && <Badge tone="warn">{x.outcome[r.outcome]}</Badge>}</div>
        {r.outcome === 'blocked' ? <p className="text-sm text-danger">{x.blockedOutput}</p> : <pre dir="auto" className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-fg">{r.responseText}</pre>}
        {results.length > 0 && (
          <ul aria-label={x.checksAria(side_)} className="mt-2 space-y-1 text-sm">
            {results.map((c) => <li key={c.label} className={c.pass ? 'text-success' : 'text-danger'}>{c.pass ? x.pass : x.fail}: {localize(t, c.label, c.label)}</li>)}
          </ul>
        )}
      </Card>
      <MetricsPanel metrics={r.metrics} title={x.usageTitle(side_)} />
    </div>
  );
}

function Differences({ a, b }: { a: GenerateResult; b: GenerateResult }) {
  const { t } = useI18n();
  const x = t.comparison.run;
  const cost = (n: number | null) => (n === null ? 'N/A' : x.estimatedCost(n.toFixed(6)));
  const rows: [string, number | null, number | null, (n: number | null) => string][] = [
    [x.latency, a.metrics.latencyMs, b.metrics.latencyMs, (n) => (n === null ? 'N/A' : t.metrics.ms(fmtNum(n)))],
    [x.promptTokens, a.metrics.promptTokens, b.metrics.promptTokens, fmtNum],
    [x.outputTokens, a.metrics.outputTokens, b.metrics.outputTokens, fmtNum],
    [x.totalTokens, a.metrics.totalTokens, b.metrics.totalTokens, fmtNum],
    [x.cost, a.metrics.estimatedCostUsd, b.metrics.estimatedCostUsd, cost],
  ];
  return (
    <Card aria-label={x.differencesAria}>
      <h2 className={h2}>{x.differences}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-subtle"><th scope="col" className="py-1 text-start font-medium">{x.metric}</th><th scope="col" className="text-start">A</th><th scope="col" className="text-start">B</th><th scope="col" className="text-start">{t.analyzer.difference}</th></tr></thead>
          <tbody>{rows.map(([l, va, vb, f]) => <tr key={l} className="border-t border-line text-fg"><th scope="row" className="py-1.5 text-start font-normal text-fg">{l}</th><td>{f(va)}</td><td>{f(vb)}</td><td><bdi dir="ltr">{fmtPct(pctDiff(va, vb))}</bdi></td></tr>)}</tbody>
        </table>
      </div>
      <p className={hint}>{x.sample}</p>
    </Card>
  );
}

export function RunComparison({ a, b }: { a: string; b: string }) {
  const { t: m_ } = useI18n();
  const x = m_.comparison.run;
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
  const blockReason = !models ? m_.common.loadingModels : ctx.keyConfigured !== true ? m_.common.setKeyFirst : usage?.state !== 'ok' ? m_.common.usageBlocked : remaining < 2 ? x.needTwo : a.trim() === '' || b.trim() === '' ? m_.comparison.ai.needBoth : !settingsOk ? x.badSettings : !confirm ? x.needConfirm : null;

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
    <div className="space-y-4" aria-label={x.aria}>
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-strong">{x.heading}</h2><Badge tone="warn">{x.badge}</Badge></div>
        <p className="text-sm text-muted">{x.explain}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="run-model" className={label}>{x.model}</label><select id="run-model" className={field} value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)}>{models?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></div>
          <div><label htmlFor="run-max" className={label}>{m_.playground.maxOutput}</label><input id="run-max" className={field} inputMode="numeric" value={maxTokens ?? String(usage?.settings.defaultMaxOutputTokens ?? 1024)} disabled={running} onChange={(e) => setMaxTokens(e.target.value)} /></div>
          <div><label htmlFor="run-temp" className={label}>{m_.playground.temperature}</label><input id="run-temp" className={field} inputMode="decimal" value={temperature} disabled={running || model?.samplingIgnored === true} onChange={(e) => setTemperature(e.target.value)} /></div>
          <div><label htmlFor="run-topp" className={label}>{m_.playground.topP}</label><input id="run-topp" className={field} inputMode="decimal" value={topP} disabled={running || model?.samplingIgnored === true} onChange={(e) => setTopP(e.target.value)} /></div>
        </div>
        {model?.samplingIgnored === true && <p className={hint}>{x.ignored}</p>}
        <label htmlFor="run-system" className={`${label} mt-3`}>{x.system}</label>
        <textarea id="run-system" dir="auto" rows={2} className={field} value={system} disabled={running} onChange={(e) => setSystem(e.target.value)} />
        <fieldset className="mt-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-medium text-fg">{x.checks}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="chk-contains" className="mb-1 block text-xs text-muted">{x.contains}</label><input id="chk-contains" dir="auto" className={field} value={checks.contains} onChange={(e) => setChecks({ ...checks, contains: e.target.value })} /></div>
            <div><label htmlFor="chk-excludes" className="mb-1 block text-xs text-muted">{x.excludes}</label><input id="chk-excludes" dir="auto" className={field} value={checks.excludes} onChange={(e) => setChecks({ ...checks, excludes: e.target.value })} /></div>
            <div><label htmlFor="chk-max" className="mb-1 block text-xs text-muted">{x.maxChars}</label><input id="chk-max" className={field} inputMode="numeric" value={checks.maxChars ?? ''} onChange={(e) => setChecks({ ...checks, maxChars: e.target.value.trim() === '' || !Number.isFinite(Number(e.target.value)) ? null : Number(e.target.value) })} /></div>
            <label className="flex items-center gap-2 pt-5 text-sm text-fg"><input type="checkbox" checked={checks.validJson} onChange={(e) => setChecks({ ...checks, validJson: e.target.checked })} />{x.validJson}</label>
          </div>
        </fieldset>
        <label className="mt-3 flex items-start gap-2 text-sm text-fg"><input type="checkbox" checked={confirm} disabled={running} onChange={(e) => setConfirm(e.target.checked)} /><span>{x.confirm}</span></label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button disabled={running || blockReason !== null} onClick={() => void onRun()}>{running ? x.running : x.button}</Button>
          <span className="text-sm text-subtle">{usage ? m_.common.leftToday(remaining) : ''}</span>
        </div>
        {blockReason && !running && <p className={hint}>{blockReason}</p>}
        <p className={hint}>{x.estimateNote}</p>
      </Card>
      {running && <Card><p className="text-sm text-muted">{x.runningNote}</p></Card>}
      {error && <ErrorCard error={error} />}
      {result && sa && sb && (
        <>
          {result.status !== 'complete' && <Card role="status"><Badge tone="warn">{result.status === 'partial' ? x.partialBadge : x.failedBadge}</Badge><p className="mt-2 text-sm text-fg">{result.status === 'partial' ? x.partial : x.neither}</p></Card>}
          <div className="grid gap-4 md:grid-cols-2"><SideCard label="A" side={sa} checks={checks} /><SideCard label="B" side={sb} checks={checks} /></div>
          {sa.ok && sb.ok && <Differences a={sa.result} b={sb.result} />}
        </>
      )}
    </div>
  );
}
