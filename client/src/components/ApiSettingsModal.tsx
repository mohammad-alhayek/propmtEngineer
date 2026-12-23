import { useEffect, useId, useState, type FormEvent } from 'react';
import { LIMITS, type UsageSummary } from '@promptforge/shared';
import { useApi } from '../context/ApiContext';
import { useI18n, type Messages, type Msg } from '../i18n';
import { errorText } from '../lib/errors';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { field, h2 } from './ui/styles';

const heading = h2;

// The message is stored as a function so it follows a later language change.
type Note = { tone: 'good' | 'bad'; text: Msg } | null;

function NoteLine({ note }: { note: Note }) {
  const { t } = useI18n();
  if (!note) return null;
  return (
    <p role={note.tone === 'bad' ? 'alert' : 'status'} className={`mt-2 text-sm ${note.tone === 'bad' ? 'text-danger' : 'text-success'}`}>
      {note.text(t)}
    </p>
  );
}

function usageStateBadge(u: UsageSummary | null, s: Messages['settings']) {
  if (!u) return <Badge>{s.usageUnknown}</Badge>;
  if (u.state === 'ok') return <Badge tone="good">{s.usageOk}</Badge>;
  return <Badge tone="bad">{u.state === 'blocked' ? s.usageCorrupt : s.usageUnreliable}</Badge>;
}

export function ApiSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = useApi();
  const { t } = useI18n();
  const s = t.settings;
  const keyId = useId();
  const [keyValue, setKeyValue] = useState('');
  const [keyNote, setKeyNote] = useState<Note>(null);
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
      setKeyNote({ tone: 'good', text: (m) => m.settings.keyStored });
    } else setKeyNote({ tone: 'bad', text: (m) => errorText(m, r.error) });
  }

  async function onRemoveKey() {
    const r = await api.removeKey();
    setKeyNote(r.ok ? { tone: 'good', text: (m) => m.settings.keyRemoved } : { tone: 'bad', text: (m) => errorText(m, r.error) });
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
      setSettingsNote({ tone: 'bad', text: (m) => m.settings.wholeNumbers });
      return;
    }
    const r = await api.saveSettings(patch);
    if (r.ok) setEdits({});
    setSettingsNote(r.ok ? { tone: 'good', text: (m) => m.settings.settingsSaved } : { tone: 'bad', text: (m) => errorText(m, r.error) });
  }

  async function onReset() {
    const r = await api.resetUsage();
    setConfirmReset(false);
    setSettingsNote(r.ok ? { tone: 'good', text: (m) => m.settings.resetDone } : { tone: 'bad', text: (m) => errorText(m, r.error) });
  }

  const today = usage?.today;
  const usageOk = usage?.state === 'ok';
  const { testing, lastTest } = api;
  const canTest = api.keyConfigured === true && usageOk && (usage?.remaining.nonGeneration ?? 0) > 0 && !testing;
  const testHint = !api.keyConfigured
    ? s.hintNoKey
    : !usageOk
      ? s.hintUsage
      : (usage?.remaining.nonGeneration ?? 0) <= 0
        ? s.hintBudget
        : null;
  // Derived from the shared state, so it can never outlive the key it was about.
  const testNote: Note = !lastTest
    ? null
    : lastTest.ok
      ? { tone: 'good', text: (m) => m.settings.testOk(lastTest.model) }
      : {
          tone: 'bad',
          text: (m) => (lastTest.error.code === 'PROVIDER_TIMEOUT' ? m.errors.testTimeout : errorText(m, lastTest.error)),
        };

  return (
    <Modal open={open} title={s.title} onClose={onClose} wide>
      {api.serverReachable === false && (
        <p role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {s.unreachable} <span dir="ltr" className="font-mono">npm run dev</span>
        </p>
      )}

      <section aria-labelledby={`${keyId}-h`} className="mb-6">
        <h3 id={`${keyId}-h`} className={heading}>{s.keyHeading}</h3>
        <p className="mb-3 text-sm text-muted">
          {s.status}{' '}
          {api.keyConfigured === null ? (
            <Badge>{t.common.checking}</Badge>
          ) : !api.keyConfigured ? (
            <Badge>{s.noKey}</Badge>
          ) : lastTest?.ok ? (
            <Badge tone="good">{s.connectedVerified(lastTest.model)}</Badge>
          ) : lastTest ? (
            <Badge tone="warn">{s.testFailed}</Badge>
          ) : (
            <Badge tone="warn">{s.notVerified}</Badge>
          )}
        </p>
        <form onSubmit={onSaveKey}>
          <label htmlFor={keyId} className="mb-1 block text-sm text-muted">{s.newKey}</label>
          <input
            id={keyId}
            type="password"
            autoComplete="off"
            dir="ltr"
            spellCheck={false}
            value={keyValue}
            onChange={(e) => setKeyValue(e.target.value)}
            maxLength={LIMITS.apiKeyMax}
            placeholder={s.keyPlaceholder}
            className={field}
          />
          <p className="mt-2 text-xs leading-relaxed text-subtle">{s.keyPrivacy}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={savingKey || keyValue.trim().length < LIMITS.apiKeyMin}>{s.saveKey}</Button>
            <Button size="sm" variant="secondary" onClick={onRemoveKey} disabled={!api.keyConfigured}>{s.removeKey}</Button>
          </div>
        </form>
        <NoteLine note={keyNote} />
      </section>

      <section className="mb-6" aria-label={s.testHeading}>
        <h3 className={heading}>{s.testHeading}</h3>
        <p className="mb-3 text-sm text-muted">{s.testExplain(usage ? s.remainingToday(usage.remaining.nonGeneration) : t.common.unknown)}</p>
        <Button size="sm" variant="secondary" onClick={() => void api.testConnection()} disabled={!canTest}>{testing ? s.testing : s.testButton}</Button>
        {testHint && <p className="mt-2 text-xs text-subtle">{testHint}</p>}
        <NoteLine note={testNote} />
      </section>

      <section aria-label={s.usageHeading}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-strong">{s.usageHeading}</h3>
          {usageStateBadge(usage, s)}
        </div>
        {usage && today ? (
          <>
            <p className="mb-2 text-xs text-subtle">{s.budgetsAreCounts}</p>
            <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className="text-subtle">{s.generationRequests}</dt>
              <dd className="text-end text-strong">{s.of(today.generation.requests, usage.settings.generationBudget)}</dd>
              <dt className="text-subtle">{s.nonGenerationRequests}</dt>
              <dd className="text-end text-strong">{s.of(today.nonGeneration.requests, usage.settings.nonGenerationBudget)}</dd>
              <dt className="text-subtle">{s.costToday}</dt>
              <dd className="text-end text-strong">
                {today.estimatedCostUsd > 0 || today.missingMetrics.cost === 0 ? s.estimated(today.estimatedCostUsd.toFixed(6)) : 'N/A'}
              </dd>
            </dl>
            {today.missingMetrics.cost > 0 && (
              <p className="mb-2 text-xs text-subtle">
                {s.missingCost(today.missingMetrics.cost)}
              </p>
            )}
            {(today.generation.ambiguous + today.nonGeneration.ambiguous > 0 || today.generation.unresolved + today.nonGeneration.unresolved > 0) && (
              <p className="mb-2 text-xs text-subtle">
                {s.ambiguous}
              </p>
            )}
            {usage.orphans > 0 && (
              <p role="status" className="mb-2 text-xs text-warning">
                {s.orphans(usage.orphans)}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-subtle">{s.usageUnavailable}</p>
        )}

        <form noValidate onSubmit={onSaveSettings} className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ['generationBudget', s.generationPerDay, LIMITS.budgetMax],
              ['nonGenerationBudget', s.nonGenerationPerDay, LIMITS.budgetMax],
              ['defaultMaxOutputTokens', s.maxOutput, 65536],
            ] as const
          ).map(([k, label, max]) => (
            <label key={k} className="flex flex-col justify-between text-sm text-muted">
              {label}
              <input
                type="number"
                min={k === 'defaultMaxOutputTokens' ? 1 : 0}
                max={max}
                step={1}
                value={shown(k)}
                disabled={!usageOk}
                onChange={(e) => setEdits({ ...edits, [k]: e.target.value })}
                className={field + ' mt-1'}
              />
            </label>
          ))}
          <div className="sm:col-span-3">
            <Button type="submit" size="sm" variant="secondary" disabled={!usageOk}>{s.saveSettings}</Button>
          </div>
        </form>
        <NoteLine note={settingsNote} />

        {usage && usage.state !== 'ok' && (
          <div className="mt-4 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
            <p className="mb-2">
              {usage.state === 'blocked' ? s.corruptExplain : s.degradedExplain}
            </p>
            <label className="mb-2 flex items-center gap-2">
              <input type="checkbox" checked={confirmReset} onChange={(e) => setConfirmReset(e.target.checked)} />
              {s.resetAck}
            </label>
            <Button size="sm" variant="secondary" disabled={!confirmReset} onClick={onReset}>{s.resetButton}</Button>
          </div>
        )}
      </section>

      <div className="mt-6 flex justify-end">
        <Button variant="secondary" onClick={onClose}>{t.common.close}</Button>
      </div>
    </Modal>
  );
}
