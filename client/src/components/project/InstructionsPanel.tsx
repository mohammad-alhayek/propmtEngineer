import { useEffect, useState, type FormEvent } from 'react';
import { PROJECT_LIMITS, estimateTokens } from '@promptforge/shared';
import type { Project, ProjectInstructions } from '@promptforge/shared';
import { useI18n } from '../../i18n';
import { api } from '../../api/client';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, hint, label, type ApiError } from './shared';

export function InstructionsPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const x = t.instructions;
  const [saved, setSaved] = useState<ProjectInstructions | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  async function load() {
    const r = await api.getInstructions(project.id);
    if (r.ok) {
      setSaved(r.data);
      setText(r.data.content);
      setError(null);
    } else setError(r.error);
  }
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!saved || busy) return;
    setBusy(true);
    setJustSaved(false);
    const r = await api.putInstructions(project.id, text, saved.revision);
    setBusy(false);
    if (r.ok) {
      setSaved(r.data);
      setError(null);
      setJustSaved(true);
      await onChanged();
    } else {
      setError(r.error);
    }
  }

  const dirty = saved !== null && text !== saved.content;
  return (
    <form noValidate onSubmit={onSave} className="space-y-4" aria-label={x.form}>
      <Card>
        <label htmlFor="pj-instr" className={label}>{x.label}</label>
        <textarea id="pj-instr" dir="auto" rows={14} className={field} value={text} onChange={(e) => setText(e.target.value)} disabled={busy || saved === null} placeholder={x.placeholder} />
        <p className={hint}>{x.hint(fmt(text.length), fmt(PROJECT_LIMITS.instructionsChars), fmt(estimateTokens(text)))}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || !dirty || text.trim() === ''}>{busy ? x.saving : x.save}</Button>
          {error?.code === 'CONFLICT' && <Button variant="secondary" onClick={() => void load()}>{x.reload}</Button>}
        </div>
        {justSaved && <p role="status" className="mt-2 text-sm text-muted">{x.saved}</p>}
      </Card>
      {error && <ErrorCard error={error} />}
    </form>
  );
}
