import { useEffect, useState } from 'react';
import { LIMITS } from '@promptforge/shared';
import type { HistoryMeta, Project, SavedPrompt } from '@promptforge/shared';
import { api } from '../../api/client';
import { useI18n, type Msg } from '../../i18n';
import { errorText, type ShownError } from '../../lib/errors';
import { listSavedPrompts } from '../../storage/savedPrompts';
import { SaveToLibrary } from '../SaveToLibrary';
import { Card } from '../ui/Card';
import { field, h2, hint, label as labelStyle } from '../ui/styles';
type Mode = 'manual' | 'history' | 'library';

// One side of a comparison. Choosing a source only fills the text box (local reads); nothing is sent anywhere.
export function PromptSource({ label, text, onChange, disabled }: { label: 'A' | 'B'; text: string; onChange: (t: string) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const x = t.comparison.source;
  const [mode, setMode] = useState<Mode>('manual');
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [history, setHistory] = useState<HistoryMeta[]>([]);
  const [library, setLibrary] = useState<SavedPrompt[]>([]);
  const [note, setNote] = useState<{ text: Msg } | null>(null);
  const id = `cmp-${label}`;

  useEffect(() => {
    if (mode !== 'history') return;
    let live = true;
    void api.listProjects().then((r) => live && r.ok && setProjects(r.data.projects));
    return () => {
      live = false;
    };
  }, [mode]);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    void api.listHistory(projectId).then((r) => live && r.ok && setHistory(r.data));
    return () => {
      live = false;
    };
  }, [projectId]);

  async function pickHistory(entryId: string) {
    if (!entryId) return;
    const r = await api.getHistory(projectId, entryId);
    if (r.ok) {
      onChange(r.data.prompt);
      setNote({ text: (m) => m.comparison.source.fromHistory });
    } else {
      const error: ShownError = r.error;
      setNote({ text: (m) => errorText(m, error) });
    }
  }
  function pickLibrary(itemId: string) {
    const it = library.find((x) => x.id === itemId);
    if (!it) return;
    onChange(it.prompt.userPrompt);
    const hasSystem = !!it.prompt.systemPrompt;
    setNote({ text: (m) => (hasSystem ? m.comparison.source.systemNotLoaded : m.comparison.source.fromLibrary) });
  }

  return (
    <Card aria-label={x.heading(label)}>
      <h2 className={h2}>{x.heading(label)}</h2>
      <fieldset className="mb-3 flex flex-wrap gap-3 text-sm text-fg">
        <legend className="sr-only">{x.legend(label)}</legend>
        {(['manual', 'history', 'library'] as const).map((m) => (
          <label key={m} className="flex items-center gap-1.5">
            <input type="radio" name={`${id}-mode`} checked={mode === m} disabled={disabled} onChange={() => { if (m === 'library') setLibrary(listSavedPrompts()); setMode(m); setNote(null); }} />
            {x[m]}
          </label>
        ))}
      </fieldset>
      {mode === 'history' && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <select aria-label={x.projectAria(label)} className={field} value={projectId} disabled={disabled} onChange={(e) => { setProjectId(e.target.value); setHistory([]); }}>
            <option value="">{x.chooseProject}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select aria-label={x.entryAria(label)} className={field} value="" disabled={disabled || !projectId} onChange={(e) => void pickHistory(e.target.value)}>
            <option value="">{history.length === 0 && projectId ? x.noHistory : x.chooseEntry}</option>
            {history.map((h) => <option key={h.id} value={h.id}>{h.task.slice(0, 60)}</option>)}
          </select>
        </div>
      )}
      {mode === 'library' && (
        <select aria-label={x.libraryAria(label)} className={`${field} mb-3`} value="" disabled={disabled} onChange={(e) => pickLibrary(e.target.value)}>
          <option value="">{library.length === 0 ? x.libraryEmpty : x.chooseSaved}</option>
          {library.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
        </select>
      )}
      <label htmlFor={id} className={labelStyle}>{x.text(label)}</label>
      <textarea id={id} dir="auto" rows={10} className={field} value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder={x.placeholder} />
      <p className={hint}>{x.count(text.length.toLocaleString('en-US'), LIMITS.analyzePromptChars.toLocaleString('en-US'))}</p>
      {note && <p role="status" className="mt-1 text-xs text-muted">{note.text(t)}</p>}
      {text.trim() !== '' && <details className="mt-3"><summary className="cursor-pointer text-sm text-muted">{x.saveSide(label)}</summary><div className="mt-2"><SaveToLibrary text={text} defaultTitle={text.trim().slice(0, 60)} source="comparison" idSuffix={`-${label}`} /></div></details>}
    </Card>
  );
}
