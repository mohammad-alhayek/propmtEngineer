import { useEffect, useState, type FormEvent } from 'react';
import { PROJECT_LIMITS, estimateTokens } from '@promptforge/shared';
import type { Project, ProjectInstructions } from '@promptforge/shared';
import { api } from '../../api/client';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, hint, type ApiError } from './shared';

export function InstructionsPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const [saved, setSaved] = useState<ProjectInstructions | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function load() {
    const r = await api.getInstructions(project.id);
    if (r.ok) {
      setSaved(r.data);
      setText(r.data.content);
      setError(null);
    } else setError(r.error);
  }
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!saved || busy) return;
    setBusy(true);
    setNote(null);
    const r = await api.putInstructions(project.id, text, saved.revision);
    setBusy(false);
    if (r.ok) {
      setSaved(r.data);
      setError(null);
      setNote('Instructions saved.');
      await onChanged();
    } else {
      setError(r.error);
    }
  }

  const dirty = saved !== null && text !== saved.content;
  return (
    <form noValidate onSubmit={onSave} className="space-y-4" aria-label="Project instructions">
      <Card>
        <label htmlFor="pj-instr" className="mb-1 block text-sm font-medium text-zinc-200">Mandatory project instructions (Markdown)</label>
        <textarea id="pj-instr" rows={14} className={field} value={text} onChange={(e) => setText(e.target.value)} disabled={busy || saved === null} placeholder="Rules every generated prompt must follow: stack, conventions, tone, things to avoid…" />
        <p className={hint}>
          {fmt(text.length)} / {fmt(PROJECT_LIMITS.instructionsChars)} characters · ≈ {fmt(estimateTokens(text))} tokens (approx., local estimate). Required before generating. These are never dropped or shortened to fit the context budget; secrets and API keys must not be stored here.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || !dirty || text.trim() === ''}>{busy ? 'Saving…' : 'Save instructions'}</Button>
          {error?.code === 'CONFLICT' && <Button variant="secondary" onClick={() => void load()}>Reload latest</Button>}
        </div>
        {note && <p role="status" className="mt-2 text-sm text-zinc-300">{note}</p>}
      </Card>
      {error && <ErrorCard error={error} />}
    </form>
  );
}
