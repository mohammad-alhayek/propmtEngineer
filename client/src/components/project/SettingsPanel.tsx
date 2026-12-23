import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { Project } from '@promptforge/shared';
import { useI18n } from '../../i18n';
import { api } from '../../api/client';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, h2, hint, label, type ApiError } from './shared';

export function SettingsPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const x = t.projectSettings;
  const navigate = useNavigate();
  const [name, setName] = useState(project.name);
  const [budget, setBudget] = useState(String(project.contextBudgetTokens));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const n = Number(budget);
    setBusy(true);
    setSaved(false);
    const r = await api.updateProject(project.id, { name, contextBudgetTokens: n, baseRevision: project.revision });
    setBusy(false);
    if (r.ok) {
      setError(null);
      setSaved(true);
      await onChanged();
    } else setError(r.error);
  }
  async function onDelete() {
    const r = await api.deleteProject(project.id);
    if (r.ok) navigate('/projects');
    else setError(r.error);
  }

  return (
    <div className="space-y-4">
      <form noValidate onSubmit={onSave} aria-label={x.form}>
        <Card>
          <h2 className={h2}>{x.heading}</h2>
          <label htmlFor="ps-name" className={label}>{x.name}</label>
          <input id="ps-name" dir="auto" className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={PROJECT_LIMITS.nameChars} disabled={busy} />
          <label htmlFor="ps-budget" className={`${label} mt-3`}>{x.budget}</label>
          <input id="ps-budget" type="number" className={field} value={budget} min={PROJECT_LIMITS.contextBudgetMin} max={PROJECT_LIMITS.contextBudgetMax} onChange={(e) => setBudget(e.target.value)} disabled={busy} />
          <p className={hint}>{x.budgetHint(fmt(PROJECT_LIMITS.contextBudgetMin), fmt(PROJECT_LIMITS.contextBudgetMax), fmt(PROJECT_LIMITS.contextBudgetDefault))}</p>
          <div className="mt-3"><Button type="submit" disabled={busy}>{x.save}</Button></div>
          {saved && <p role="status" className="mt-2 text-sm text-muted">{x.saved}</p>}
        </Card>
      </form>
      {error && (
        <div className="space-y-2">
          <ErrorCard error={error} />
          {error.code === 'CONFLICT' && <Button variant="secondary" onClick={() => void onChanged()}>{x.reload}</Button>}
        </div>
      )}
      <Card className="border-danger/40">
        <h2 className={h2}>{x.deleteHeading}</h2>
        <p className="text-sm text-muted">{x.deleteExplain}</p>
        {confirm ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void onDelete()}>{x.deleteConfirm(project.name)}</Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>{x.keep}</Button>
          </div>
        ) : (
          <div className="mt-3"><Button variant="secondary" onClick={() => setConfirm(true)}>{x.deleteButton}</Button></div>
        )}
      </Card>
    </div>
  );
}
