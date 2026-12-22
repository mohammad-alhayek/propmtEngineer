import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { LIMITS } from '@promptforge/shared';
import type { GenerateResult, ModelConfig, PromptInput, ThinkingLevel } from '@promptforge/shared';
import type { ClientErrorCode } from '../api/client';
import { MetricsPanel } from '../components/MetricsPanel';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { useApi } from '../context/ApiContext';
import { saveResultAsPrompt } from '../storage/savedPrompts';

const field =
  'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const label = 'mb-1 block text-sm font-medium text-zinc-200';
const hint = 'mt-1 text-xs leading-relaxed text-zinc-400';

const ERROR_TITLE: Partial<Record<ClientErrorCode, string>> = {
  NO_KEY: 'No API key',
  BUDGET_EXCEEDED: 'Daily budget reached',
  BUSY: 'Busy',
  PROVIDER_ERROR: 'Provider error',
  PROVIDER_TIMEOUT: 'No answer in time',
  INVALID_INPUT: 'Invalid input',
  USAGE_FILE_CORRUPT: 'Usage tracking blocked',
  USAGE_UNRELIABLE: 'Usage tracking unreliable',
  IDEMPOTENCY_CONFLICT: 'Request conflict',
  UNREACHABLE: 'Server unreachable',
  FORBIDDEN: 'Request refused',
};
// Errors after which a provider call may have happened and was counted.
const COUNTED: ClientErrorCode[] = ['PROVIDER_ERROR', 'PROVIDER_TIMEOUT'];

interface Snapshot {
  input: PromptInput;
  config: ModelConfig;
}

function OutcomeBanner({ r }: { r: GenerateResult }) {
  if (r.outcome === 'blocked') {
    return (
      <div role="alert" className="rounded-lg border border-red-400/30 bg-red-400/10 p-4 text-sm text-red-200">
        <Badge tone="bad">Blocked</Badge>
        <p className="mt-2 font-medium">No response was generated.</p>
        <p className="mt-1">
          The provider blocked this request
          {r.blockReason ? ` (prompt block reason: ${r.blockReason})` : ''}
          {r.finishReason ? ` (finish reason: ${r.finishReason})` : ''}. It was still counted against your budget.
        </p>
      </div>
    );
  }
  if (r.outcome === 'truncated') {
    return (
      <p role="status" className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
        <Badge tone="warn">Truncated</Badge> The output token limit was reached, so the text below is partial. Raise “Max output tokens” to get more.
      </p>
    );
  }
  if (r.outcome === 'incomplete') {
    return (
      <p role="status" className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
        <Badge tone="warn">Incomplete</Badge> The provider ended the response early{r.finishReason ? ` (finish reason: ${r.finishReason})` : ''}. The text below may be partial.
      </p>
    );
  }
  return <Badge tone="good">Completed</Badge>;
}

export default function Playground() {
  const api = useApi();
  const { models, usage } = api;
  const [modelId, setModelId] = useState<string | null>(null);
  const [system, setSystem] = useState('');
  const [user, setUser] = useState('');
  const [temperature, setTemperature] = useState('1');
  const [topP, setTopP] = useState('0.95');
  const [maxTokens, setMaxTokens] = useState<string | null>(null);
  const [thinking, setThinking] = useState<'default' | ThinkingLevel>('default');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<{ code: ClientErrorCode; message: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: string } | null>(null);
  const inFlight = useRef(false);

  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const maxTokensValue = maxTokens ?? String(usage?.settings.defaultMaxOutputTokens ?? 1024);
  const levels = model?.thinking.levels ?? null;
  const usageOk = usage?.state === 'ok';
  const remaining = usage?.remaining.generation ?? 0;

  const blockReason = !models
    ? 'Loading models…'
    : api.keyConfigured !== true
      ? 'Set an API key in API Settings first.'
      : !usageOk
        ? 'Usage tracking is blocked or unreliable. Open API Settings to resolve it.'
        : remaining <= 0
          ? 'The daily generation budget is used up.'
          : user.trim() === ''
            ? 'Enter a user prompt.'
            : null;

  function validate(): { input: PromptInput; config: ModelConfig } | string {
    if (!model) return 'No model selected.';
    if (user.length > LIMITS.userPromptChars) return `User prompt is over ${LIMITS.userPromptChars.toLocaleString('en-US')} characters.`;
    if (system.length > LIMITS.systemPromptChars) return `System prompt is over ${LIMITS.systemPromptChars.toLocaleString('en-US')} characters.`;
    const t = Number(temperature);
    const p = Number(topP);
    const m = Number(maxTokensValue);
    if (temperature.trim() === '' || !Number.isFinite(t) || t < 0 || t > 2) return 'Temperature must be between 0 and 2.';
    if (topP.trim() === '' || !Number.isFinite(p) || p < 0 || p > 1) return 'Top P must be between 0 and 1.';
    if (!Number.isInteger(m) || m < 1 || m > model.outputTokenLimit) return `Max output tokens must be a whole number from 1 to ${model.outputTokenLimit.toLocaleString('en-US')}.`;
    return {
      input: { userPrompt: user, ...(system.trim() ? { systemPrompt: system } : {}) },
      config: {
        model: model.id,
        temperature: t,
        topP: p,
        maxOutputTokens: m,
        thinking: thinking !== 'default' && levels?.includes(thinking) ? { mode: 'level', level: thinking } : { mode: 'off' },
      },
    };
  }

  async function onRun(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || running || blockReason) return; // one submission at a time
    const v = validate();
    if (typeof v === 'string') {
      setFormError(v);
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
    setSaveNote(r.ok ? { ok: true, text: `Saved as “${r.item.title}”. The Library page (Phase 6) will list it.` } : { ok: false, text: r.message });
  }

  const sampling = model?.samplingIgnored;
  const applied = result?.appliedConfig;

  return (
    <>
      <PageHeader
        title="Playground"
        description="Run a prompt against Gemini and inspect the response with measured and provider-reported metrics."
        badge={<Badge tone="good">Available</Badge>}
      />
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <form noValidate onSubmit={onRun} className="space-y-4" aria-label="Prompt and settings">
          <Card>
            <label htmlFor="pg-system" className={label}>System prompt <span className="font-normal text-zinc-400">(optional)</span></label>
            <textarea id="pg-system" rows={3} value={system} onChange={(e) => setSystem(e.target.value)} disabled={running} className={field} placeholder="Instructions that set the model’s role or rules" />
            <label htmlFor="pg-user" className={`${label} mt-4`}>User prompt</label>
            <textarea id="pg-user" rows={6} value={user} onChange={(e) => setUser(e.target.value)} disabled={running} className={field} placeholder="What do you want the model to do?" />
            <p className={hint}>Sent as separate system and user parts. Nothing is sent until you press Run.</p>
          </Card>

          <Card>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">Model settings</h2>
            <label htmlFor="pg-model" className={label}>Model</label>
            <select id="pg-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => { setModelId(e.target.value); setThinking('default'); }} className={field}>
              {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ' (recommended)' : ''}</option>))}
            </select>
            {model && <p className={hint}>Output limit {model.outputTokenLimit.toLocaleString('en-US')} tokens. Model data verified {models?.lastVerified}.</p>}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pg-temp" className={label}>Temperature</label>
                <input id="pg-temp" type="number" min={0} max={2} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} disabled={running || sampling === true} className={field} />
                {sampling === true && <p className={hint}>Not sent: Google documents that this model ignores temperature.</p>}
              </div>
              <div>
                <label htmlFor="pg-topp" className={label}>Top P</label>
                <input id="pg-topp" type="number" min={0} max={1} step={0.05} value={topP} onChange={(e) => setTopP(e.target.value)} disabled={running || sampling === true} className={field} />
                {sampling === true && <p className={hint}>Not sent: Google documents that this model ignores top P.</p>}
              </div>
            </div>
            {sampling === null && <p className={hint}>Whether this model applies temperature and top P is not confirmed in Google’s docs. They are sent, but may have no effect.</p>}

            <div className="mt-4">
              <label htmlFor="pg-max" className={label}>Max output tokens</label>
              <input id="pg-max" type="number" min={1} max={model?.outputTokenLimit} step={1} value={maxTokensValue} onChange={(e) => setMaxTokens(e.target.value)} disabled={running} className={field} />
              <p className={hint}>Keeps usage small. Thinking tokens may or may not count toward this limit (not confirmed in the docs).</p>
            </div>

            <div className="mt-4">
              <label htmlFor="pg-think" className={label}>Thinking</label>
              <select id="pg-think" value={thinking} onChange={(e) => setThinking(e.target.value as 'default' | ThinkingLevel)} disabled={running || !levels} className={field}>
                <option value="default">Provider default (no control sent)</option>
                {levels?.map((l) => (<option key={l} value={l}>Level: {l}</option>))}
              </select>
              {!levels ? (
                <p className={hint}>Thinking control is unavailable for this model: its supported levels are not verified, so the provider default applies.</p>
              ) : (
                <p className={hint}>Verified levels: {levels.join(', ')}. {model && !model.thinking.canDisable && 'This model cannot turn thinking off; “provider default” does not mean off.'}</p>
              )}
            </div>
          </Card>

          <div>
            <Button type="submit" disabled={running || blockReason !== null}>{running ? 'Running…' : 'Run (1 generation request)'}</Button>
            <span className="ml-3 text-sm text-zinc-400">{usage ? `${remaining} left today · budgets count requests, not money` : ''}</span>
            {blockReason && !running && <p className={hint}>{blockReason} {api.keyConfigured !== true && <Link to="/" className="underline">Home</Link>}</p>}
            {formError && <p role="alert" className="mt-2 text-sm text-red-300">{formError}</p>}
          </div>
        </form>

        <div className="space-y-4" aria-live="polite">
          {running && <Card><p className="text-sm text-zinc-300">Waiting for Gemini… This cannot be cancelled once sent, and the request is counted whatever happens.</p></Card>}

          {error && (
            <Card role="alert" className="border-red-400/30">
              <Badge tone="bad">{ERROR_TITLE[error.code] ?? 'Error'}</Badge>
              <p className="mt-2 text-sm text-red-200">{error.message}</p>
              {COUNTED.includes(error.code) && <p className="mt-2 text-xs text-zinc-300">This request was counted against your budget. It is not retried automatically; pressing Run again sends a new request.</p>}
              {error.code === 'NO_KEY' && <p className="mt-2 text-xs text-zinc-300">Open “API Settings” in the sidebar to add a key.</p>}
            </Card>
          )}

          {result && (
            <>
              <Card>
                <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">Response</h2>
                <OutcomeBanner r={result} />
                {result.outcome !== 'blocked' && (
                  <pre data-testid="response-text" className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-zinc-100">{result.responseText || '(empty response)'}</pre>
                )}
                {result.replayed && <p className={hint}>Shown from an identical earlier request; no new provider call was made.</p>}
                {applied && (
                  <p className={hint}>
                    Sent: {applied.model}; temperature {applied.temperature ?? 'not sent'}; top P {applied.topP ?? 'not sent'}; max output {applied.maxOutputTokens.toLocaleString('en-US')};{' '}
                    thinking {applied.thinking.mode === 'level' ? `level ${applied.thinking.level}` : 'provider default'}.
                  </p>
                )}
              </Card>
              <MetricsPanel metrics={result.metrics} />
              {result.outcome !== 'blocked' && (
                <Card>
                  <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-400">Save to saved prompts</h2>
                  <label htmlFor="pg-save" className={label}>Title</label>
                  <div className="flex gap-2">
                    <input id="pg-save" value={saveTitle} onChange={(e) => setSaveTitle(e.target.value)} maxLength={120} className={field} />
                    <Button type="button" variant="secondary" onClick={onSave}>Save</Button>
                  </div>
                  {saveNote && <p role={saveNote.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${saveNote.ok ? 'text-emerald-300' : 'text-red-300'}`}>{saveNote.text}</p>}
                </Card>
              )}
            </>
          )}
          {!running && !error && !result && <Card className="border-dashed"><p className="text-sm text-zinc-300">No run yet. The response and metrics will appear here after you press Run.</p></Card>}
        </div>
      </div>
    </>
  );
}
