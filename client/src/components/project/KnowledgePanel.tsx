import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { PROJECT_LIMITS, estimateTokens } from '@promptforge/shared';
import type { KnowledgeFile, KnowledgeMeta, Project } from '@promptforge/shared';
import { api } from '../../api/client';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, h2, hint, type ApiError } from './shared';

export function KnowledgePanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const [files, setFiles] = useState<KnowledgeMeta[] | null>(null);
  const [editing, setEditing] = useState<KnowledgeFile | null>(null); // null = adding a new file
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  async function load() {
    const r = await api.listKnowledge(project.id);
    if (r.ok) setFiles(r.data);
    else setError(r.error);
  }
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  function reset() {
    setEditing(null);
    setName('');
    setContent('');
    setAlways(false);
  }

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > PROJECT_LIMITS.knowledgeFileChars * 4) {
      setError({ code: 'LIMIT_EXCEEDED', message: 'That file is far over the size limit. Nothing was read or sent.' });
      return;
    }
    const text = await f.text(); // read in the browser; nothing is uploaded until you press Save
    setName(f.name);
    setContent(text);
    setNote(`Loaded “${f.name}” into the form. Review it, then press Save.`);
  }

  async function onEdit(id: string) {
    const r = await api.getKnowledge(project.id, id);
    if (!r.ok) return setError(r.error);
    setEditing(r.data);
    setName(r.data.name);
    setContent(r.data.content);
    setAlways(r.data.alwaysInclude);
    setError(null);
    setNote(null);
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNote(null);
    const r = editing
      ? await api.updateKnowledge(project.id, editing.id, { name, content, alwaysInclude: always, baseRevision: editing.revision })
      : await api.addKnowledge(project.id, { name, content, alwaysInclude: always });
    setBusy(false);
    if (r.ok) {
      setError(null);
      setNote(editing ? 'File updated.' : 'File added.');
      reset();
      await load();
      await onChanged();
    } else setError(r.error);
  }

  async function onDelete(id: string) {
    const r = await api.deleteKnowledge(project.id, id);
    setConfirmDelete(null);
    if (r.ok) {
      if (editing?.id === id) reset();
      await load();
      await onChanged();
    } else setError(r.error);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <form noValidate onSubmit={onSave} className="space-y-4" aria-label="Knowledge file form">
        <Card>
          <h2 className={h2}>{editing ? `Edit “${editing.name}”` : 'Add a knowledge file'}</h2>
          <label htmlFor="kn-name" className="mb-1 block text-sm font-medium text-zinc-200">File name (display only)</label>
          <input id="kn-name" className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={PROJECT_LIMITS.nameChars} disabled={busy} />
          <label htmlFor="kn-content" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Markdown content</label>
          <textarea id="kn-content" rows={12} className={field} value={content} onChange={(e) => setContent(e.target.value)} disabled={busy} />
          <p className={hint}>{fmt(content.length)} / {fmt(PROJECT_LIMITS.knowledgeFileChars)} characters · ≈ {fmt(estimateTokens(content))} tokens (approx., local estimate). Never put keys or secrets in knowledge.</p>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-zinc-200"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} disabled={busy} /> Always include in generation</label>
            <label className="text-sm text-zinc-300">Load from a .md file: <input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={(e) => void onPick(e)} disabled={busy} aria-label="Load a Markdown file" /></label>
          </div>
          <div className="mt-3 flex gap-2">
            <Button type="submit" disabled={busy || name.trim() === '' || content.trim() === ''}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add file'}</Button>
            {editing && <Button variant="secondary" onClick={reset}>Cancel edit</Button>}
          </div>
          {note && <p role="status" className="mt-2 text-sm text-zinc-300">{note}</p>}
        </Card>
        {error && (
          <div className="space-y-2">
            <ErrorCard error={error} />
            {error.code === 'CONFLICT' && editing && <Button variant="secondary" onClick={() => void onEdit(editing.id)}>Reload latest version of this file</Button>}
          </div>
        )}
      </form>
      <Card aria-label="Knowledge files">
        <h2 className={h2}>Files ({files?.length ?? 0} / {PROJECT_LIMITS.knowledgeFiles})</h2>
        {files?.length === 0 && <p className="text-sm text-zinc-400">No knowledge files yet. Nothing is sent to Gemini unless you select it (or mark it “always include”) when generating.</p>}
        <ul className="space-y-3">
          {files?.map((f) => (
            <li key={f.id} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-white">{f.name}</span>
                {f.alwaysInclude && <Badge tone="accent">Always include</Badge>}
              </div>
              <p className={hint}>{fmt(f.chars)} characters · ≈ {fmt(estimateTokens('x'.repeat(f.chars)))} tokens (approx.)</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void onEdit(f.id)} aria-label={`Edit ${f.name}`}>Edit</Button>
                {confirmDelete === f.id ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => void onDelete(f.id)} aria-label={`Confirm delete ${f.name}`}>Confirm delete</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Keep</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(f.id)} aria-label={`Delete ${f.name}`}>Delete</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
