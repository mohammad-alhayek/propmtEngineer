import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { Project } from '@promptforge/shared';
import { api } from '../../api/client';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, h2, hint, type ApiError } from './shared';

export function SettingsPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const navigate = useNavigate();
  const [name, setName] = useState(project.name);
  const [budget, setBudget] = useState(String(project.contextBudgetTokens));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const n = Number(budget);
    setBusy(true);
    setNote(null);
    const r = await api.updateProject(project.id, { name, contextBudgetTokens: n, baseRevision: project.revision });
    setBusy(false);
    if (r.ok) {
      setError(null);
      setNote('Settings saved.');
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
      <form noValidate onSubmit={onSave} aria-label="Project settings">
        <Card>
          <h2 className={h2}>Settings</h2>
          <label htmlFor="ps-name" className="mb-1 block text-sm font-medium text-zinc-200">Project name</label>
          <input id="ps-name" className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={PROJECT_LIMITS.nameChars} disabled={busy} />
          <label htmlFor="ps-budget" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Context budget (estimated tokens)</label>
          <input id="ps-budget" type="number" className={field} value={budget} min={PROJECT_LIMITS.contextBudgetMin} max={PROJECT_LIMITS.contextBudgetMax} onChange={(e) => setBudget(e.target.value)} disabled={busy} />
          <p className={hint}>
            A cap you choose ({fmt(PROJECT_LIMITS.contextBudgetMin)}–{fmt(PROJECT_LIMITS.contextBudgetMax)}, default {fmt(PROJECT_LIMITS.contextBudgetDefault)}) on what one generation sends, measured with a local approximation (≈ approx.). It is not a model input limit. Mandatory instructions are never cut to fit it.
          </p>
          <div className="mt-3"><Button type="submit" disabled={busy}>Save settings</Button></div>
          {note && <p role="status" className="mt-2 text-sm text-zinc-300">{note}</p>}
        </Card>
      </form>
      {error && (
        <div className="space-y-2">
          <ErrorCard error={error} />
          {error.code === 'CONFLICT' && <Button variant="secondary" onClick={() => void onChanged()}>Reload project</Button>}
        </div>
      )}
      <Card className="border-red-400/30">
        <h2 className={h2}>Delete project</h2>
        <p className="text-sm text-zinc-300">Permanently removes this project’s instructions, knowledge, memory versions and history from this machine. This cannot be undone.</p>
        {confirm ? (
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" onClick={() => void onDelete()}>Yes, delete “{project.name}” permanently</Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Keep project</Button>
          </div>
        ) : (
          <div className="mt-3"><Button variant="secondary" onClick={() => setConfirm(true)}>Delete project…</Button></div>
        )}
      </Card>
    </div>
  );
}
