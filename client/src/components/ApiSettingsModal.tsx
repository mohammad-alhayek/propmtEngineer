import { useEffect, useId, useState, type FormEvent } from 'react';
import { LIMITS, type UsageSummary } from '@promptforge/shared';
import { useApi } from '../context/ApiContext';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';

const heading = 'mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-400';
const input =
  'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 disabled:opacity-50';

type Note = { tone: 'good' | 'bad'; text: string } | null;

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p role={note.tone === 'bad' ? 'alert' : 'status'} className={`mt-2 text-sm ${note.tone === 'bad' ? 'text-red-300' : 'text-emerald-300'}`}>
      {note.text}
    </p>
  );
}

function usageStateBadge(u: UsageSummary | null) {
  if (!u) return <Badge>Unknown</Badge>;
  if (u.state === 'ok') return <Badge tone="good">Tracking OK</Badge>;
  return <Badge tone="bad">{u.state === 'blocked' ? 'Blocked (corrupt file)' : 'Unreliable'}</Badge>;
}

export function ApiSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = useApi();
  const keyId = useId();
  const [keyValue, setKeyValue] = useState('');
  const [keyNote, setKeyNote] = useState<Note>(null);
  const [testNote, setTestNote] = useState<Note>(null);
  const [testing, setTesting] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [settingsNote, setSettingsNote] = useState<Note>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  // Only the fields the user has edited; the rest show the server's current values.
  const [edits, setEdits] = useState<Partial<Record<'generationBudget' | 'nonGenerationBudget' | 'defaultMaxOutputTokens', string>>>({});
  const usage = api.usage;
  const shown = (k: keyof typeof edits) => edits[k] ?? String(usage?.settings[k] ?? '');

  // Re-read local state each time the dialog opens. Local reads only; no provider call.
  useEffect(() => {
    if (open) void api.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function onSaveKey(e: FormEvent) {
    e.preventDefault();
    if (savingKey) return;
    setSavingKey(true);
    const r = await api.saveKey(keyValue);
    setSavingKey(false);
    if (r.ok) {
      setKeyValue(''); // the key is not kept in the page after it is sent
      setTestNote(null);
      setKeyNote({ tone: 'good', text: 'Key stored in server memory. It has not been verified yet.' });
    } else setKeyNote({ tone: 'bad', text: r.error.message });
  }

  async function onRemoveKey() {
    const r = await api.removeKey();
    setTestNote(null);
    setKeyNote(r.ok ? { tone: 'good', text: 'Key removed from server memory.' } : { tone: 'bad', text: r.error.message });
  }

  async function onTest() {
    if (testing) return;
    setTesting(true);
    setTestNote(null);
    const r = await api.testConnection();
    setTesting(false);
    setTestNote(
      r.ok
        ? { tone: 'good', text: `Connection OK. The provider accepted the key (checked model metadata for ${r.data.model}).` }
        : { tone: 'bad', text: r.error.message },
    );
  }

  async function onSaveSettings(e: FormEvent) {
    e.preventDefault();
    const n = (s: string) => (s.trim() === '' ? NaN : Number(s));
    const patch = {
      generationBudget: n(shown('generationBudget')),
      nonGenerationBudget: n(shown('nonGenerationBudget')),
      defaultMaxOutputTokens: n(shown('defaultMaxOutputTokens')),
    };
    if (Object.values(patch).some((v) => !Number.isInteger(v))) {
      setSettingsNote({ tone: 'bad', text: 'Enter whole numbers.' });
      return;
    }
    const r = await api.saveSettings(patch);
    if (r.ok) setEdits({});
    setSettingsNote(r.ok ? { tone: 'good', text: 'Settings saved.' } : { tone: 'bad', text: r.error.message });
  }

  async function onReset() {
    const r = await api.resetUsage();
    setConfirmReset(false);
    setSettingsNote(r.ok ? { tone: 'good', text: 'Usage tracking was reset. Earlier counters were backed up on disk.' } : { tone: 'bad', text: r.error.message });
  }

  const today = usage?.today;
  const usageOk = usage?.state === 'ok';
  const canTest = api.keyConfigured === true && usageOk && (usage?.remaining.nonGeneration ?? 0) > 0 && !testing;
  const testHint = !api.keyConfigured
    ? 'Set a key first.'
    : !usageOk
      ? 'Usage tracking must be healthy before any provider request.'
      : (usage?.remaining.nonGeneration ?? 0) <= 0
        ? 'The non-generation budget is used up for today.'
        : null;

  return (
    <Modal open={open} title="API Settings" onClose={onClose} wide>
      {api.serverReachable === false && (
        <p role="alert" className="mb-4 rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-300">
          Cannot reach the local PromptForge server. Start it with <span className="font-mono">npm run dev</span>.
        </p>
      )}

      <section aria-labelledby={`${keyId}-h`} className="mb-6">
        <h3 id={`${keyId}-h`} className={heading}>Gemini API key</h3>
        <p className="mb-3 text-sm text-zinc-300">
          Status:{' '}
          {api.keyConfigured === null ? (
            <Badge>Checking…</Badge>
          ) : !api.keyConfigured ? (
            <Badge>No key</Badge>
          ) : api.lastTest?.ok ? (
            <Badge tone="good">Connected · verified{api.lastTest.model ? ` (${api.lastTest.model})` : ''}</Badge>
          ) : api.lastTest ? (
            <Badge tone="warn">Connection test failed</Badge>
          ) : (
            <Badge tone="warn">Key set (not verified)</Badge>
          )}
        </p>
        <form onSubmit={onSaveKey}>
          <label htmlFor={keyId} className="mb-1 block text-sm text-zinc-300">New key</label>
          <input
            id={keyId}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={keyValue}
            onChange={(e) => setKeyValue(e.target.value)}
            maxLength={LIMITS.apiKeyMax}
            placeholder="Paste your Gemini API key"
            className={input}
          />
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Held in the backend’s memory only. Never written to disk, logged, or sent back to this page. It is forgotten when the server restarts.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={savingKey || keyValue.trim().length < LIMITS.apiKeyMin}>Save key</Button>
            <Button size="sm" variant="secondary" onClick={onRemoveKey} disabled={!api.keyConfigured}>Remove key</Button>
          </div>
        </form>
        <NoteLine note={keyNote} />
      </section>

      <section className="mb-6" aria-label="Connection test">
        <h3 className={heading}>Connection test</h3>
        <p className="mb-3 text-sm text-zinc-300">
          Sends <strong className="font-medium text-white">one model-metadata request</strong> to Gemini. It does not generate text, and it counts
          against the non-generation budget ({usage ? `${usage.remaining.nonGeneration} left today` : 'unknown'}). It runs only when you press the button.
        </p>
        <Button size="sm" variant="secondary" onClick={onTest} disabled={!canTest}>{testing ? 'Testing…' : 'Test connection'}</Button>
        {testHint && <p className="mt-2 text-xs text-zinc-400">{testHint}</p>}
        <NoteLine note={testNote} />
      </section>

      <section aria-label="Usage and budgets">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className={heading + ' mb-0'}>Usage today</h3>
          {usageStateBadge(usage)}
        </div>
        {usage && today ? (
          <>
            <p className="mb-2 text-xs text-zinc-400">Budgets count requests; they are not a spending limit.</p>
            <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-400">Generation requests</dt>
              <dd className="text-right text-white">{today.generation.requests} of {usage.settings.generationBudget}</dd>
              <dt className="text-zinc-400">Non-generation requests</dt>
              <dd className="text-right text-white">{today.nonGeneration.requests} of {usage.settings.nonGenerationBudget}</dd>
              <dt className="text-zinc-400">Estimated cost today</dt>
              <dd className="text-right text-white">
                {today.estimatedCostUsd > 0 || today.missingMetrics.cost === 0 ? `≈ $${today.estimatedCostUsd.toFixed(6)} (Estimated)` : 'N/A'}
              </dd>
            </dl>
            {today.missingMetrics.cost > 0 && (
              <p className="mb-2 text-xs text-zinc-400">
                {today.missingMetrics.cost} request(s) today had no usable cost data and are not in the estimate.
              </p>
            )}
            {(today.generation.ambiguous + today.nonGeneration.ambiguous > 0 || today.generation.unresolved + today.nonGeneration.unresolved > 0) && (
              <p className="mb-2 text-xs text-zinc-400">
                Some requests ended without a confirmed outcome (timeout, dropped connection or interrupted run). They are counted as used.
              </p>
            )}
            {usage.orphans > 0 && (
              <p role="status" className="mb-2 text-xs text-amber-300">
                {usage.orphans} earlier request(s) have not confirmed completion. A timeout does not prove the provider stopped working.
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-zinc-400">Usage is not available.</p>
        )}

        <form noValidate onSubmit={onSaveSettings} className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ['generationBudget', 'Generation / day', LIMITS.budgetMax],
              ['nonGenerationBudget', 'Non-generation / day', LIMITS.budgetMax],
              ['defaultMaxOutputTokens', 'Default max output tokens', 65536],
            ] as const
          ).map(([k, label, max]) => (
            <label key={k} className="text-sm text-zinc-300">
              {label}
              <input
                type="number"
                min={k === 'defaultMaxOutputTokens' ? 1 : 0}
                max={max}
                step={1}
                value={shown(k)}
                disabled={!usageOk}
                onChange={(e) => setEdits({ ...edits, [k]: e.target.value })}
                className={input + ' mt-1'}
              />
            </label>
          ))}
          <div className="sm:col-span-3">
            <Button type="submit" size="sm" variant="secondary" disabled={!usageOk}>Save settings</Button>
          </div>
        </form>
        <NoteLine note={settingsNote} />

        {usage && usage.state !== 'ok' && (
          <div className="mt-4 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">
            <p className="mb-2">
              {usage.state === 'blocked'
                ? 'The usage file was corrupt and has been backed up. All AI requests stay blocked until you reset usage tracking.'
                : 'Usage tracking could not be saved, so all AI requests are blocked until you reset it.'}
            </p>
            <label className="mb-2 flex items-center gap-2">
              <input type="checkbox" checked={confirmReset} onChange={(e) => setConfirmReset(e.target.checked)} />
              I understand today’s counters will start from zero.
            </label>
            <Button size="sm" variant="secondary" disabled={!confirmReset} onClick={onReset}>Reset usage tracking</Button>
          </div>
        )}
      </section>

      <div className="mt-6 flex justify-end">
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </Modal>
  );
}
