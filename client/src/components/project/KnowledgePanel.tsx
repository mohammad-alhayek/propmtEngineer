import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { PROJECT_LIMITS, estimateTokens } from '@promptforge/shared';
import type { KnowledgeFile, KnowledgeMeta, Project } from '@promptforge/shared';
import { useI18n, type Msg } from '../../i18n';
import { api } from '../../api/client';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, h2, hint, label, type ApiError } from './shared';

export function KnowledgePanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const x = t.knowledge;
  const [files, setFiles] = useState<KnowledgeMeta[] | null>(null);
  const [editing, setEditing] = useState<KnowledgeFile | null>(null); // null = adding a new file
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [note, setNote] = useState<{ text: Msg } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  async function load() {
    const r = await api.listKnowledge(project.id);
    if (r.ok) setFiles(r.data);
    else setError(r.error);
  }
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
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
      setError({ code: 'LIMIT_EXCEEDED', message: t.knowledge.tooBig });
      return;
    }
    const text = await f.text(); // read in the browser; nothing is uploaded until you press Save
    setName(f.name);
    setContent(text);
    setNote({ text: (m) => m.knowledge.loaded(f.name) });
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
      const wasEdit = editing !== null;
      setNote({ text: (m) => (wasEdit ? m.knowledge.updated : m.knowledge.added) });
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
      <form noValidate onSubmit={onSave} className="space-y-4" aria-label={x.form}>
        <Card>
          <h2 className={h2}>{editing ? x.edit(editing.name) : x.add}</h2>
          <label htmlFor="kn-name" className={label}>{x.name}</label>
          <input id="kn-name" dir="auto" className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={PROJECT_LIMITS.nameChars} disabled={busy} />
          <label htmlFor="kn-content" className={`${label} mt-3`}>{x.content}</label>
          <textarea id="kn-content" dir="auto" rows={12} className={field} value={content} onChange={(e) => setContent(e.target.value)} disabled={busy} />
          <p className={hint}>{x.hint(fmt(content.length), fmt(PROJECT_LIMITS.knowledgeFileChars), fmt(estimateTokens(content)))}</p>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-fg"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} disabled={busy} /> {x.always}</label>
            {/* The native file control's own text follows the browser, not the app, so it is visually hidden behind a translated button. */}
            <label className="flex flex-wrap items-center gap-2 text-sm text-muted">
              {x.load}
              <span className="relative inline-flex min-h-8 cursor-pointer items-center rounded-lg border border-field/60 px-3 text-sm font-medium text-fg hover:border-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
                {x.chooseFile}
                <input type="file" className="absolute inset-0 cursor-pointer opacity-0" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={(e) => void onPick(e)} disabled={busy} aria-label={x.loadAria} />
              </span>
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <Button type="submit" disabled={busy || name.trim() === '' || content.trim() === ''}>{busy ? x.saving : editing ? x.saveChanges : x.addFile}</Button>
            {editing && <Button variant="secondary" onClick={reset}>{x.cancelEdit}</Button>}
          </div>
          {note && <p role="status" className="mt-2 text-sm text-muted">{note.text(t)}</p>}
        </Card>
        {error && (
          <div className="space-y-2">
            <ErrorCard error={error} />
            {error.code === 'CONFLICT' && editing && <Button variant="secondary" onClick={() => void onEdit(editing.id)}>{x.reload}</Button>}
          </div>
        )}
      </form>
      <Card aria-label={x.list}>
        <h2 className={h2}>{x.files(files?.length ?? 0, PROJECT_LIMITS.knowledgeFiles)}</h2>
        {files?.length === 0 && <p className="text-sm text-subtle">{x.empty}</p>}
        <ul className="space-y-3">
          {files?.map((f) => (
            <li key={f.id} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span dir="auto" className="min-w-0 break-words text-sm font-medium text-strong">{f.name}</span>
                {f.alwaysInclude && <Badge tone="accent">{x.alwaysBadge}</Badge>}
              </div>
              <p className={hint}>{x.fileInfo(fmt(f.chars), fmt(estimateTokens('x'.repeat(f.chars))))}</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void onEdit(f.id)} aria-label={x.editAria(f.name)}>{t.common.edit}</Button>
                {confirmDelete === f.id ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => void onDelete(f.id)} aria-label={x.confirmDeleteAria(f.name)}>{t.common.confirmDelete}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>{t.common.keep}</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(f.id)} aria-label={x.deleteAria(f.name)}>{t.common.delete}</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
