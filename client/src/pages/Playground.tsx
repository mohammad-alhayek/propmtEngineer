import { useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { LIMITS } from '@promptforge/shared';
import type { GenerateResult, ModelConfig, PromptInput, ThinkingLevel } from '@promptforge/shared';
import type { ClientErrorCode } from '../api/client';
import { MetricsPanel } from '../components/MetricsPanel';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { ErrorCard } from '../components/project/shared';
import { field, h2, hint, label } from '../components/ui/styles';
import { useApi } from '../context/ApiContext';
import { useI18n, type Msg } from '../i18n';
import { localize } from '../lib/errors';
import { saveResultAsPrompt } from '../storage/savedPrompts';

interface Snapshot {
  input: PromptInput;
  config: ModelConfig;
}

function OutcomeBanner({ r }: { r: GenerateResult }) {
  const { t } = useI18n();
  const x = t.playground;
  const finish = r.finishReason ? t.common.finishReason(r.finishReason) : '';
  if (r.outcome === 'blocked') {
    return (
      <div role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
        <Badge tone="bad">{t.common.blocked}</Badge>
        <p className="mt-2 font-medium">{x.noResponse}</p>
        <p className="mt-1">{x.blocked}{r.blockReason ? t.common.blockReason(r.blockReason) : ''}{finish}{x.stillCounted}</p>
      </div>
    );
  }
  if (r.outcome === 'truncated') {
    return (
      <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
        <Badge tone="warn">{x.truncatedBadge}</Badge> {x.truncated}
      </p>
    );
  }
  if (r.outcome === 'incomplete') {
    return (
      <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
        <Badge tone="warn">{x.incompleteBadge}</Badge> {x.incomplete}{finish}{x.incompleteTail}
      </p>
    );
  }
  return <Badge tone="good">{x.completed}</Badge>;
}

export default function Playground() {
  const { t } = useI18n();
  const x = t.playground;
  const api = useApi();
  const { models, usage } = api;
  const [modelId, setModelId] = useState<string | null>(null);
  const [system, setSystem] = useState('');
  // The Analyzer can hand over an optimized prompt via router state. It is only placed in the field; nothing runs.
  const handoff = (useLocation().state as { userPrompt?: unknown } | null)?.userPrompt;
  const [user, setUser] = useState(typeof handoff === 'string' ? handoff : '');
  const [temperature, setTemperature] = useState('1');
  const [topP, setTopP] = useState('0.95');
  const [maxTokens, setMaxTokens] = useState<string | null>(null);
  const [thinking, setThinking] = useState<'default' | ThinkingLevel>('default');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<{ code: ClientErrorCode; message: string } | null>(null);
  const [formError, setFormError] = useState<{ text: Msg } | null>(null);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: Msg } | null>(null);
  const inFlight = useRef(false);

  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const maxTokensValue = maxTokens ?? String(usage?.settings.defaultMaxOutputTokens ?? 1024);
  const levels = model?.thinking.levels ?? null;
  const usageOk = usage?.state === 'ok';
  const remaining = usage?.remaining.generation ?? 0;

  const blockReason = !models
    ? t.common.loadingModels
    : api.keyConfigured !== true
      ? t.common.setKeyFirst
      : !usageOk
        ? t.common.usageBlocked
        : remaining <= 0
          ? t.common.budgetUsedUp
          : user.trim() === ''
            ? x.needUser
            : null;

  function validate(): { input: PromptInput; config: ModelConfig } | Msg {
    if (!model) return (m) => m.playground.noModel;
    if (user.length > LIMITS.userPromptChars) return (m) => m.playground.userTooLong(LIMITS.userPromptChars.toLocaleString('en-US'));
    if (system.length > LIMITS.systemPromptChars) return (m) => m.playground.systemTooLong(LIMITS.systemPromptChars.toLocaleString('en-US'));
    const temp = Number(temperature);
    const p = Number(topP);
    const max = Number(maxTokensValue);
    const limit = model.outputTokenLimit;
    if (temperature.trim() === '' || !Number.isFinite(temp) || temp < 0 || temp > 2) return (m) => m.playground.badTemperature;
    if (topP.trim() === '' || !Number.isFinite(p) || p < 0 || p > 1) return (m) => m.playground.badTopP;
    if (!Number.isInteger(max) || max < 1 || max > limit) return (m) => m.playground.badMax(limit.toLocaleString('en-US'));
    return {
      input: { userPrompt: user, ...(system.trim() ? { systemPrompt: system } : {}) },
      config: {
        model: model.id,
        temperature: temp,
        topP: p,
        maxOutputTokens: max,
        thinking: thinking !== 'default' && levels?.includes(thinking) ? { mode: 'level', level: thinking } : { mode: 'off' },
      },
    };
  }

  async function onRun(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || running || blockReason) return; // one submission at a time
    const v = validate();
    if (typeof v === 'function') {
      setFormError({ text: v });
      return;
    }
    setFormError(null);
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setResult(null);
    setSaveNote(null);
    setSaveTitle('');
    setSnapshot(v);
    // A fresh id per click: pressing Run again is a new, deliberate request. No automatic retry.
    const r = await api.generate({ requestId: crypto.randomUUID(), ...v });
    inFlight.current = false;
    setRunning(false);
    if (r.ok) setResult(r.data);
    else setError(r.error);
  }

  function onSave() {
    if (!result || !snapshot) return;
    const r = saveResultAsPrompt(saveTitle, {
      id: crypto.randomUUID(),
      input: snapshot.input,
      config: snapshot.config,
      responseText: result.responseText,
      outcome: result.outcome,
      metrics: result.metrics,
      createdAt: new Date().toISOString(),
    });
    setSaveNote(
      r.ok
        ? { ok: true, text: (m) => m.playground.savedAs(r.item.title) }
        : { ok: false, text: (m) => localize(m, r.message, m.errors.code.INTERNAL) },
    );
  }

  const sampling = model?.samplingIgnored;
  const applied = result?.appliedConfig;

  return (
    <>
      <PageHeader title={x.title} description={x.description} />
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <form noValidate onSubmit={onRun} className="space-y-4" aria-label={x.form}>
          <Card>
            <label htmlFor="pg-system" className={label}>{x.system} <span className="font-normal text-subtle">{x.optional}</span></label>
            <textarea id="pg-system" dir="auto" rows={3} value={system} onChange={(e) => setSystem(e.target.value)} disabled={running} className={field} placeholder={x.systemPlaceholder} />
            <label htmlFor="pg-user" className={`${label} mt-4`}>{x.user}</label>
            <textarea id="pg-user" dir="auto" rows={6} value={user} onChange={(e) => setUser(e.target.value)} disabled={running} className={field} placeholder={x.userPlaceholder} />
            <p className={hint}>{x.sentNote}</p>
          </Card>

          <Card>
            <h2 className={h2}>{x.modelSettings}</h2>
            <label htmlFor="pg-model" className={label}>{t.common.model}</label>
            <select id="pg-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => { setModelId(e.target.value); setThinking('default'); }} className={field}>
              {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ` ${t.common.recommended}` : ''}</option>))}
            </select>
            {model && <p className={hint}>{x.outputLimit(model.outputTokenLimit.toLocaleString('en-US'), models?.lastVerified ?? '')}</p>}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pg-temp" className={label}>{x.temperature}</label>
                <input id="pg-temp" type="number" min={0} max={2} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} disabled={running || sampling === true} className={field} />
                {sampling === true && <p className={hint}>{x.tempIgnored}</p>}
              </div>
              <div>
                <label htmlFor="pg-topp" className={label}>{x.topP}</label>
                <input id="pg-topp" type="number" min={0} max={1} step={0.05} value={topP} onChange={(e) => setTopP(e.target.value)} disabled={running || sampling === true} className={field} />
                {sampling === true && <p className={hint}>{x.topPIgnored}</p>}
              </div>
            </div>
            {sampling === null && <p className={hint}>{x.samplingUnknown}</p>}

            <div className="mt-4">
              <label htmlFor="pg-max" className={label}>{x.maxOutput}</label>
              <input id="pg-max" type="number" min={1} max={model?.outputTokenLimit} step={1} value={maxTokensValue} onChange={(e) => setMaxTokens(e.target.value)} disabled={running} className={field} />
              <p className={hint}>{x.maxOutputHint}</p>
            </div>

            <div className="mt-4">
              <label htmlFor="pg-think" className={label}>{x.thinking}</label>
              <select id="pg-think" value={thinking} onChange={(e) => setThinking(e.target.value as 'default' | ThinkingLevel)} disabled={running || !levels} className={field}>
                <option value="default">{x.providerDefaultOption}</option>
                {levels?.map((l) => (<option key={l} value={l}>{x.level(l)}</option>))}
              </select>
              {!levels ? (
                <p className={hint}>{x.noLevels}</p>
              ) : (
                <p className={hint}>{x.levels(levels.join(', '))} {model && !model.thinking.canDisable && x.cannotDisable}</p>
              )}
            </div>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={running || blockReason !== null}>{running ? x.running : x.button}</Button>
            <span className="text-sm text-subtle">{usage ? t.common.leftTodayBudget(remaining) : ''}</span>
            {blockReason && !running && <p className={`${hint} basis-full`}>{blockReason}</p>}
            {formError && <p role="alert" className="basis-full text-sm text-danger">{formError.text(t)}</p>}
          </div>
        </form>

        <div className="min-w-0 space-y-4" aria-live="polite">
          {running && <Card><p className="text-sm text-muted">{t.common.waitNote(x.waiting)}</p></Card>}

          {error && <ErrorCard error={error} resend={x.buttonName} />}

          {result && (
            <>
              <Card>
                <h2 className={h2}>{x.response}</h2>
                <OutcomeBanner r={result} />
                {result.outcome !== 'blocked' && (
                  <pre data-testid="response-text" dir="auto" className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-fg">{result.responseText || x.emptyResponse}</pre>
                )}
                {result.replayed && <p className={hint}>{t.common.replayed}</p>}
                {applied && (
                  <p className={hint}>
                    {x.sent(
                      applied.model,
                      String(applied.temperature ?? x.notSent),
                      String(applied.topP ?? x.notSent),
                      applied.maxOutputTokens.toLocaleString('en-US'),
                      applied.thinking.mode === 'level' ? x.levelLower(applied.thinking.level) : x.providerDefault,
                    )}
                  </p>
                )}
              </Card>
              <MetricsPanel metrics={result.metrics} />
              {result.outcome !== 'blocked' && (
                <Card>
                  <h2 className={h2}>{x.saveHeading}</h2>
                  <label htmlFor="pg-save" className={label}>{x.saveTitle}</label>
                  <div className="flex gap-2">
                    <input id="pg-save" dir="auto" value={saveTitle} onChange={(e) => setSaveTitle(e.target.value)} maxLength={120} className={field} />
                    <Button type="button" variant="secondary" onClick={onSave}>{t.common.save}</Button>
                  </div>
                  {saveNote && <p role={saveNote.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${saveNote.ok ? 'text-success' : 'text-danger'}`}>{saveNote.text(t)}</p>}
                </Card>
              )}
            </>
          )}
          {!running && !error && !result && <Card className="border-dashed"><p className="text-sm text-muted">{x.empty}</p></Card>}
        </div>
      </div>
    </>
  );
}
