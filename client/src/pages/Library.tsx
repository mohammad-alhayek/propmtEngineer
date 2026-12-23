import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Project, SavedPrompt } from '@promptforge/shared';
import { api } from '../api/client';
import { field, hint, h2, label } from '../components/project/shared';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { useI18n, type Messages, type Msg } from '../i18n';
import { errorText, localize, type ShownError } from '../lib/errors';
import { addLibraryPrompt, deleteLibraryPrompt, libraryReadable, listSavedPrompts, searchLibrary, updateLibraryPrompt } from '../storage/savedPrompts';

const splitTags = (s: string) => s.split(',');
// The two categories the app itself assigns are shown translated; stored values never change.
const categoryName = (t: Messages, c: string) => (c === 'Uncategorized' ? t.library.uncategorized : c === 'Project prompts' ? t.library.projectCategory : c);
const storageNote = (message: string): Msg => (m) => localize(m, message, m.errors.code.INTERNAL);

export default function Library() {
  const { t } = useI18n();
  const x = t.library;
  const navigate = useNavigate();
  const [items, setItems] = useState<SavedPrompt[]>([]);
  const [readable, setReadable] = useState(true);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [favs, setFavs] = useState(false);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [system, setSystem] = useState('');
  const [cat, setCat] = useState('');
  const [tags, setTags] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: Msg } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [target, setTarget] = useState('');

  function load() {
    setReadable(libraryReadable());
    setItems(listSavedPrompts());
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      load();
      void api.listProjects().then((r) => r.ok && setProjects(r.data.projects)); // local read
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const categories = useMemo(() => [...new Set(items.map((i) => i.category))].sort(), [items]);
  const allTags = useMemo(() => [...new Set(items.flatMap((i) => i.tags))].sort(), [items]);
  const shown = useMemo(() => searchLibrary(items, { query, category, tag, favoritesOnly: favs }), [items, query, category, tag, favs]);

  function startNew() {
    setEditing('new');
    setTitle('');
    setText('');
    setSystem('');
    setCat('');
    setTags('');
    setNote(null);
  }
  function startEdit(i: SavedPrompt) {
    setEditing(i.id);
    setTitle(i.title);
    setText(i.prompt.userPrompt);
    setSystem(i.prompt.systemPrompt ?? '');
    setCat(i.category);
    setTags(i.tags.join(', '));
    setNote(null);
  }
  function onSave(e: FormEvent) {
    e.preventDefault();
    const prompt = { userPrompt: text, ...(system.trim() ? { systemPrompt: system } : {}) };
    const r = editing === 'new' ? addLibraryPrompt({ title, prompt, category: cat, tags: splitTags(tags), source: 'manual' }) : updateLibraryPrompt(editing as string, { title, prompt, category: cat, tags: splitTags(tags) });
    if (r.ok) {
      const added = editing === 'new';
      setNote({ ok: true, text: (m) => (added ? m.library.added : m.library.updated) });
      setEditing(null);
      load();
    } else setNote({ ok: false, text: storageNote(r.message) });
  }
  function onDelete(id: string) {
    const r = deleteLibraryPrompt(id);
    setConfirmDelete(null);
    setNote(r.ok ? { ok: true, text: (m) => m.library.deleted } : { ok: false, text: r.message ? storageNote(r.message) : (m) => m.library.couldNotDelete });
    if (r.ok) load();
  }
  function onFavorite(i: SavedPrompt) {
    const r = updateLibraryPrompt(i.id, { favorite: !i.favorite });
    if (!r.ok) setNote({ ok: false, text: storageNote(r.message) });
    load();
  }
  async function onCopy(i: SavedPrompt) {
    try {
      await navigator.clipboard.writeText(i.prompt.userPrompt);
      setNote({ ok: true, text: (m) => m.common.copied });
    } catch {
      setNote({ ok: false, text: (m) => m.common.copyFailed });
    }
  }
  async function addToProject(i: SavedPrompt) {
    if (!target) return setNote({ ok: false, text: (m) => m.library.chooseProject });
    const r = await api.addKnowledge(target, { name: `${i.title.slice(0, 90)}.md`, content: i.prompt.userPrompt, alwaysInclude: false });
    if (r.ok) return setNote({ ok: true, text: (m) => m.library.addedToProject(i.title) });
    const error: ShownError = r.error;
    setNote({ ok: false, text: (m) => errorText(m, error) });
  }

  return (
    <>
      <PageHeader title={x.title} description={x.description} />
      {!readable && <Card role="alert" className="mb-4 border-danger/40"><Badge tone="bad">{x.unreadableBadge}</Badge><p className="mt-2 text-sm text-danger">{x.unreadable}</p></Card>}
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0 space-y-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2"><label htmlFor="lib-q" className="mb-1 block text-xs text-muted">{x.search}</label><input id="lib-q" dir="auto" className={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={x.searchPlaceholder} /></div>
              <div><label htmlFor="lib-cat" className="mb-1 block text-xs text-muted">{x.category}</label><select id="lib-cat" className={field} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">{x.all}</option>{categories.map((c) => <option key={c} value={c}>{categoryName(t, c)}</option>)}</select></div>
              <div><label htmlFor="lib-tag" className="mb-1 block text-xs text-muted">{x.tag}</label><select id="lib-tag" className={field} value={tag} onChange={(e) => setTag(e.target.value)}><option value="">{x.all}</option>{allTags.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-fg"><input type="checkbox" checked={favs} onChange={(e) => setFavs(e.target.checked)} />{x.favoritesOnly}</label>
              <Button size="sm" onClick={startNew} disabled={!readable}>{x.newPrompt}</Button>
              <span className="text-sm text-subtle">{x.count(shown.length, items.length)}</span>
            </div>
          </Card>
          {note && <p role="status" className={`text-sm ${note.ok ? 'text-success' : 'text-danger'}`}>{note.text(t)}</p>}
          {items.length === 0 && <Card className="border-dashed"><p className="text-sm text-muted">{x.empty}</p></Card>}
          <ul className="space-y-3" aria-label={x.list}>
            {shown.map((i) => (
              <li key={i.id}>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span dir="auto" className="min-w-0 break-words font-semibold text-strong">{i.favorite ? '★ ' : ''}{i.title}</span>
                    <span className="flex flex-wrap gap-1.5"><Badge>{categoryName(t, i.category)}</Badge>{i.tags.map((tagName) => <Badge key={tagName} tone="accent">{tagName}</Badge>)}</span>
                  </div>
                  <p dir="auto" className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-sm text-muted">{i.prompt.userPrompt}</p>
                  {i.prompt.systemPrompt && <p className={hint}>{x.hasSystem}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" aria-pressed={i.favorite} onClick={() => onFavorite(i)} aria-label={i.favorite ? x.unfavoriteAria(i.title) : x.favoriteAria(i.title)}>{i.favorite ? x.unfavorite : x.favorite}</Button>
                    <Button size="sm" variant="secondary" onClick={() => startEdit(i)} aria-label={x.editAria(i.title)}>{t.common.edit}</Button>
                    <Button size="sm" variant="secondary" onClick={() => void onCopy(i)} aria-label={x.copyAria(i.title)}>{t.common.copy}</Button>
                    <Button size="sm" variant="secondary" onClick={() => navigate('/playground', { state: { userPrompt: i.prompt.userPrompt } })}>{x.playground}</Button>
                    <Button size="sm" variant="secondary" onClick={() => navigate('/analyzer', { state: { prompt: i.prompt.userPrompt } })}>{x.analyzer}</Button>
                    <Button size="sm" variant="secondary" onClick={() => navigate('/comparison', { state: { a: i.prompt.userPrompt } })}>{x.compare}</Button>
                    {confirmDelete === i.id ? (
                      <><Button size="sm" variant="secondary" onClick={() => onDelete(i.id)} aria-label={x.confirmDeleteAria(i.title)}>{t.common.confirmDelete}</Button><Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>{t.common.keep}</Button></>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(i.id)} aria-label={x.deleteAria(i.title)}>{t.common.delete}</Button>
                    )}
                  </div>
                  {projects.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor={`proj-${i.id}`}>{x.projectFor(i.title)}</label>
                      <select id={`proj-${i.id}`} className={`${field} max-w-56`} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">{x.addToProject}</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                      <Button size="sm" variant="secondary" onClick={() => void addToProject(i)} aria-label={x.addKnowledgeAria(i.title)}>{x.addKnowledge}</Button>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          {editing ? (
            <form noValidate onSubmit={onSave} aria-label={x.editorForm}>
              <Card>
                <h2 className={h2}>{editing === 'new' ? x.newPrompt : x.editHeading}</h2>
                <label htmlFor="le-title" className={label}>{x.titleLabel}</label>
                <input id="le-title" dir="auto" className={field} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
                <label htmlFor="le-text" className={`${label} mt-3`}>{x.prompt}</label>
                <textarea id="le-text" dir="auto" rows={8} className={field} value={text} onChange={(e) => setText(e.target.value)} />
                <label htmlFor="le-system" className={`${label} mt-3`}>{x.system}</label>
                <textarea id="le-system" dir="auto" rows={2} className={field} value={system} onChange={(e) => setSystem(e.target.value)} />
                <label htmlFor="le-cat" className={`${label} mt-3`}>{x.category}</label>
                <input id="le-cat" dir="auto" className={field} value={cat} onChange={(e) => setCat(e.target.value)} placeholder={x.uncategorized} />
                <label htmlFor="le-tags" className={`${label} mt-3`}>{x.tags}</label>
                <input id="le-tags" dir="auto" className={field} value={tags} onChange={(e) => setTags(e.target.value)} />
                <p className={hint}>{x.storageNote}</p>
                <div className="mt-3 flex gap-2"><Button type="submit">{t.common.save}</Button><Button variant="secondary" onClick={() => setEditing(null)}>{t.common.cancel}</Button></div>
              </Card>
            </form>
          ) : (
            <Card className="border-dashed"><p className="text-sm text-muted">{x.select}</p></Card>
          )}
        </div>
      </div>
    </>
  );
}
