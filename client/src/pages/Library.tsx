import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Project, SavedPrompt } from '@promptforge/shared';
import { api } from '../api/client';
import { field, hint, h2 } from '../components/project/shared';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { addLibraryPrompt, deleteLibraryPrompt, libraryReadable, listSavedPrompts, searchLibrary, updateLibraryPrompt } from '../storage/savedPrompts';

const splitTags = (s: string) => s.split(',');

export default function Library() {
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
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [target, setTarget] = useState('');

  function load() {
    setReadable(libraryReadable());
    setItems(listSavedPrompts());
  }
  useEffect(() => {
    const t = setTimeout(() => {
      load();
      void api.listProjects().then((r) => r.ok && setProjects(r.data.projects)); // local read
    }, 0);
    return () => clearTimeout(t);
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
      setNote({ ok: true, text: editing === 'new' ? 'Prompt added.' : 'Prompt updated.' });
      setEditing(null);
      load();
    } else setNote({ ok: false, text: r.message });
  }
  function onDelete(id: string) {
    const r = deleteLibraryPrompt(id);
    setConfirmDelete(null);
    setNote(r.ok ? { ok: true, text: 'Prompt deleted from the Library. Project history is unaffected.' } : { ok: false, text: r.message ?? 'Could not delete.' });
    if (r.ok) load();
  }
  function onFavorite(i: SavedPrompt) {
    const r = updateLibraryPrompt(i.id, { favorite: !i.favorite });
    if (!r.ok) setNote({ ok: false, text: r.message });
    load();
  }
  async function onCopy(i: SavedPrompt) {
    try {
      await navigator.clipboard.writeText(i.prompt.userPrompt);
      setNote({ ok: true, text: 'Copied to the clipboard.' });
    } catch {
      setNote({ ok: false, text: 'Copy failed. Select the text and copy it manually.' });
    }
  }
  async function addToProject(i: SavedPrompt) {
    if (!target) return setNote({ ok: false, text: 'Choose a project first.' });
    const r = await api.addKnowledge(target, { name: `${i.title.slice(0, 90)}.md`, content: i.prompt.userPrompt, alwaysInclude: false });
    setNote(r.ok ? { ok: true, text: `Added “${i.title}” to the project as a knowledge file (not always included). The Library entry is unchanged.` } : { ok: false, text: r.error.message });
  }

  return (
    <>
      <PageHeader
        title="Prompt Library"
        description="Prompts you chose to keep, stored in this browser. Separate from project history. Searching and viewing never contact Gemini."
        badge={<Badge tone="good">Available</Badge>}
      />
      {!readable && <Card role="alert" className="mb-4 border-red-400/30"><Badge tone="bad">Library unreadable</Badge><p className="mt-2 text-sm text-red-200">The saved data in this browser could not be read. It has not been changed or overwritten, and new saves are refused until it is fixed.</p></Card>}
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2"><label htmlFor="lib-q" className="mb-1 block text-xs text-zinc-300">Search</label><input id="lib-q" className={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Title, text, category or tag" /></div>
              <div><label htmlFor="lib-cat" className="mb-1 block text-xs text-zinc-300">Category</label><select id="lib-cat" className={field} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></div>
              <div><label htmlFor="lib-tag" className="mb-1 block text-xs text-zinc-300">Tag</label><select id="lib-tag" className={field} value={tag} onChange={(e) => setTag(e.target.value)}><option value="">All</option>{allTags.map((c) => <option key={c}>{c}</option>)}</select></div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-zinc-200"><input type="checkbox" checked={favs} onChange={(e) => setFavs(e.target.checked)} />Favorites only</label>
              <Button size="sm" onClick={startNew} disabled={!readable}>New prompt</Button>
              <span className="text-sm text-zinc-400">{shown.length} of {items.length}</span>
            </div>
          </Card>
          {note && <p role="status" className={`text-sm ${note.ok ? 'text-emerald-300' : 'text-red-300'}`}>{note.text}</p>}
          {items.length === 0 && <Card className="border-dashed"><p className="text-sm text-zinc-300">The Library is empty. Save a prompt from Projects, the Analyzer, the Playground or Comparison, or add one here.</p></Card>}
          <ul className="space-y-3" aria-label="Library prompts">
            {shown.map((i) => (
              <li key={i.id}>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-white">{i.favorite ? '★ ' : ''}{i.title}</span>
                    <span className="flex flex-wrap gap-1.5"><Badge>{i.category}</Badge>{i.tags.map((t) => <Badge key={t} tone="accent">{t}</Badge>)}</span>
                  </div>
                  <p className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-sm text-zinc-300">{i.prompt.userPrompt}</p>
                  {i.prompt.systemPrompt && <p className={hint}>Has a system prompt.</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" aria-pressed={i.favorite} onClick={() => onFavorite(i)} aria-label={`${i.favorite ? 'Unfavorite' : 'Favorite'} ${i.title}`}>{i.favorite ? 'Unfavorite' : 'Favorite'}</Button>
                    <Button size="sm" variant="secondary" onClick={() => startEdit(i)} aria-label={`Edit ${i.title}`}>Edit</Button>
                    <Button size="sm" variant="secondary" onClick={() => void onCopy(i)} aria-label={`Copy ${i.title}`}>Copy</Button>
                    <Button size="sm" variant="secondary" onClick={() => navigate('/playground', { state: { userPrompt: i.prompt.userPrompt } })}>Playground</Button>
                    <Button size="sm" variant="secondary" onClick={() => navigate('/analyzer', { state: { prompt: i.prompt.userPrompt } })}>Analyzer</Button>
                    <Button size="sm" variant="secondary" onClick={() => navigate('/comparison', { state: { a: i.prompt.userPrompt } })}>Compare</Button>
                    {confirmDelete === i.id ? (
                      <><Button size="sm" variant="secondary" onClick={() => onDelete(i.id)} aria-label={`Confirm delete ${i.title}`}>Confirm delete</Button><Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Keep</Button></>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(i.id)} aria-label={`Delete ${i.title}`}>Delete</Button>
                    )}
                  </div>
                  {projects.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor={`proj-${i.id}`}>Project for {i.title}</label>
                      <select id={`proj-${i.id}`} className={`${field} max-w-56`} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Add to project…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                      <Button size="sm" variant="secondary" onClick={() => void addToProject(i)} aria-label={`Add ${i.title} to the selected project`}>Add as knowledge</Button>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </div>
        <div>
          {editing ? (
            <form noValidate onSubmit={onSave} aria-label="Prompt editor">
              <Card>
                <h2 className={h2}>{editing === 'new' ? 'New prompt' : 'Edit prompt'}</h2>
                <label htmlFor="le-title" className="mb-1 block text-sm font-medium text-zinc-200">Title</label>
                <input id="le-title" className={field} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
                <label htmlFor="le-text" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Prompt</label>
                <textarea id="le-text" rows={8} className={field} value={text} onChange={(e) => setText(e.target.value)} />
                <label htmlFor="le-system" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">System prompt (optional)</label>
                <textarea id="le-system" rows={2} className={field} value={system} onChange={(e) => setSystem(e.target.value)} />
                <label htmlFor="le-cat" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Category</label>
                <input id="le-cat" className={field} value={cat} onChange={(e) => setCat(e.target.value)} placeholder="Uncategorized" />
                <label htmlFor="le-tags" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Tags (comma-separated)</label>
                <input id="le-tags" className={field} value={tags} onChange={(e) => setTags(e.target.value)} />
                <p className={hint}>Saved in this browser (about 3 MB in total). A save that does not fit is refused and nothing is changed.</p>
                <div className="mt-3 flex gap-2"><Button type="submit">Save</Button><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
              </Card>
            </form>
          ) : (
            <Card className="border-dashed"><p className="text-sm text-zinc-300">Select Edit on a prompt or press New prompt. Library entries are copies: editing or deleting one never changes a project’s history, and deleting history never changes the Library.</p></Card>
          )}
        </div>
      </div>
    </>
  );
}
