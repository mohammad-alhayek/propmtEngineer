import { useEffect, useState } from 'react';
import { LIMITS } from '@promptforge/shared';
import type { HistoryMeta, Project, SavedPrompt } from '@promptforge/shared';
import { api } from '../../api/client';
import { listSavedPrompts } from '../../storage/savedPrompts';
import { SaveToLibrary } from '../SaveToLibrary';
import { Card } from '../ui/Card';

const field = 'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 disabled:opacity-50';
type Mode = 'manual' | 'history' | 'library';

// One side of a comparison. Choosing a source only fills the text box (local reads); nothing is sent anywhere.
export function PromptSource({ label, text, onChange, disabled }: { label: 'A' | 'B'; text: string; onChange: (t: string) => void; disabled?: boolean }) {
  const [mode, setMode] = useState<Mode>('manual');
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [history, setHistory] = useState<HistoryMeta[]>([]);
  const [library, setLibrary] = useState<SavedPrompt[]>([]);
  const [note, setNote] = useState<string | null>(null);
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
    if (mode !== 'library') return;
    const t = setTimeout(() => setLibrary(listSavedPrompts()), 0);
    return () => clearTimeout(t);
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
      setNote('Loaded from project history. The history entry is not changed.');
    } else setNote(r.error.message);
  }
  function pickLibrary(itemId: string) {
    const it = library.find((x) => x.id === itemId);
    if (!it) return;
    onChange(it.prompt.userPrompt);
    setNote(it.prompt.systemPrompt ? 'Loaded the user prompt. This entry also has a system prompt, which is not loaded.' : 'Loaded from the Library.');
  }

  return (
    <Card aria-label={`Prompt ${label}`}>
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-400">Prompt {label}</h2>
      <fieldset className="mb-3 flex flex-wrap gap-3 text-sm text-zinc-200">
        <legend className="sr-only">Source for prompt {label}</legend>
        {(['manual', 'history', 'library'] as const).map((m) => (
          <label key={m} className="flex items-center gap-1.5">
            <input type="radio" name={`${id}-mode`} checked={mode === m} disabled={disabled} onChange={() => { setMode(m); setNote(null); }} />
            {m === 'manual' ? 'Manual' : m === 'history' ? 'Project history' : 'Library'}
          </label>
        ))}
      </fieldset>
      {mode === 'history' && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <select aria-label={`Project for prompt ${label}`} className={field} value={projectId} disabled={disabled} onChange={(e) => { setProjectId(e.target.value); setHistory([]); }}>
            <option value="">Choose a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select aria-label={`History entry for prompt ${label}`} className={field} value="" disabled={disabled || !projectId} onChange={(e) => void pickHistory(e.target.value)}>
            <option value="">{history.length === 0 && projectId ? 'No history yet' : 'Choose an entry…'}</option>
            {history.map((h) => <option key={h.id} value={h.id}>{h.task.slice(0, 60)}</option>)}
          </select>
        </div>
      )}
      {mode === 'library' && (
        <select aria-label={`Library prompt for prompt ${label}`} className={`${field} mb-3`} value="" disabled={disabled} onChange={(e) => pickLibrary(e.target.value)}>
          <option value="">{library.length === 0 ? 'The Library is empty' : 'Choose a saved prompt…'}</option>
          {library.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
        </select>
      )}
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-zinc-200">Prompt {label} text</label>
      <textarea id={id} rows={10} className={field} value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="Paste or load a prompt" />
      <p className="mt-1 text-xs text-zinc-400">{text.length.toLocaleString('en-US')} / {LIMITS.analyzePromptChars.toLocaleString('en-US')} characters. The text is compared as data and is not run unless you confirm a run.</p>
      {note && <p role="status" className="mt-1 text-xs text-zinc-300">{note}</p>}
      {text.trim() !== '' && <details className="mt-3"><summary className="cursor-pointer text-sm text-zinc-300">Save prompt {label} to the Library</summary><div className="mt-2"><SaveToLibrary text={text} defaultTitle={text.trim().slice(0, 60)} source="comparison" idSuffix={`-${label}`} /></div></details>}
    </Card>
  );
}
