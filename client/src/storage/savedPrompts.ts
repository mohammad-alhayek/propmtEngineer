import { scanSecrets, type PromptInput, type RunResult, type SavedPrompt } from '@promptforge/shared';

// Minimal typed LocalStorage wrapper for saved prompts (Phase 3). The Library UI, categories,
// search and the standalone-run cap arrive in Phase 4.
const KEY = 'promptforge.savedPrompts';
const VERSION = 1;
export const MAX_STORAGE_BYTES = 3 * 1024 * 1024;

interface Stored {
  version: number;
  items: SavedPrompt[];
}
// LocalStorage must never hold keys or tokens. Each string is checked on its own, so nothing is
// matched across field boundaries.
const SECRET_MESSAGE = 'The text looks like it contains a secret (key or token). Remove it before saving. Nothing was saved.';
function hasSecret(v: unknown): boolean {
  if (typeof v === 'string') return scanSecrets(v) !== null;
  return typeof v === 'object' && v !== null && Object.values(v).some(hasSecret);
}

export type SaveResult = { ok: true; item: SavedPrompt } | { ok: false; message: string };

function read(): Stored | null {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return { version: VERSION, items: [] };
  try {
    const parsed = JSON.parse(raw) as Stored;
    if (parsed.version === VERSION && Array.isArray(parsed.items)) return parsed;
  } catch {
    /* unreadable */
  }
  return null; // never overwrite data we cannot read
}

export function listSavedPrompts(): SavedPrompt[] {
  return read()?.items ?? [];
}

export function saveResultAsPrompt(title: string, run: RunResult): SaveResult {
  const trimmed = title.trim();
  if (!trimmed) return { ok: false, message: 'Enter a title.' };
  const store = read();
  if (!store) return { ok: false, message: 'Saved prompts in this browser could not be read, so nothing was changed.' };
  const now = new Date().toISOString();
  const item: SavedPrompt = {
    id: crypto.randomUUID(),
    title: trimmed.slice(0, 120),
    prompt: run.input,
    category: 'Uncategorized',
    tags: [],
    favorite: false,
    createdAt: now,
    updatedAt: now,
    lastRun: run,
    source: 'playground',
  };
  if (hasSecret(item)) return { ok: false, message: SECRET_MESSAGE };
  const next = JSON.stringify({ version: VERSION, items: [item, ...store.items] });
  if (next.length * 2 > MAX_STORAGE_BYTES) {
    return { ok: false, message: 'Browser storage is full (about 3 MB). Nothing was saved; delete saved prompts to free space.' };
  }
  try {
    localStorage.setItem(KEY, next);
  } catch {
    return { ok: false, message: 'The browser refused to store this. Nothing was saved.' };
  }
  return { ok: true, item };
}

// ---- Global Library (Phase 6D). Same storage key and format as the Phase 3 saved prompts, so existing
// data keeps working. Every write is checked against the size cap and rejected whole if it does not fit;
// nothing is ever evicted or partly stored, and unreadable data is never overwritten. ----
export type LibrarySource = NonNullable<SavedPrompt['source']>;
export type LibraryResult = { ok: true; item: SavedPrompt } | { ok: false; message: string };

export function libraryReadable(): boolean {
  return read() !== null;
}

function persist(items: SavedPrompt[]): string | null {
  const next = JSON.stringify({ version: VERSION, items });
  if (next.length * 2 > MAX_STORAGE_BYTES) return 'The Library is full (about 3 MB). Nothing was saved; delete prompts to free space.';
  try {
    localStorage.setItem(KEY, next);
  } catch {
    return 'The browser refused to store this. Nothing was saved.';
  }
  return null;
}

const clean = (t: string[]) => [...new Set(t.map((x) => x.trim()).filter(Boolean))].slice(0, 20);

export function addLibraryPrompt(input: { title: string; prompt: PromptInput; category?: string; tags?: string[]; source: LibrarySource }): LibraryResult {
  const title = input.title.trim();
  if (!title) return { ok: false, message: 'Enter a title.' };
  if (input.prompt.userPrompt.trim() === '') return { ok: false, message: 'The prompt is empty.' };
  const store = read();
  if (!store) return { ok: false, message: 'The Library in this browser could not be read, so nothing was changed.' };
  const now = new Date().toISOString();
  const item: SavedPrompt = {
    id: crypto.randomUUID(),
    title: title.slice(0, 120),
    prompt: input.prompt,
    category: input.category?.trim() || 'Uncategorized',
    tags: clean(input.tags ?? []),
    favorite: false,
    createdAt: now,
    updatedAt: now,
    source: input.source,
  };
  if (hasSecret(item)) return { ok: false, message: SECRET_MESSAGE };
  const err = persist([item, ...store.items]);
  return err ? { ok: false, message: err } : { ok: true, item };
}

export function updateLibraryPrompt(id: string, patch: Partial<Pick<SavedPrompt, 'title' | 'prompt' | 'category' | 'tags' | 'favorite'>>): LibraryResult {
  const store = read();
  if (!store) return { ok: false, message: 'The Library in this browser could not be read, so nothing was changed.' };
  const cur = store.items.find((i) => i.id === id);
  if (!cur) return { ok: false, message: 'That prompt no longer exists.' };
  const next: SavedPrompt = { ...cur, ...patch, updatedAt: new Date().toISOString() };
  if (patch.title !== undefined) {
    if (!patch.title.trim()) return { ok: false, message: 'Enter a title.' };
    next.title = patch.title.trim().slice(0, 120);
  }
  if (patch.prompt && patch.prompt.userPrompt.trim() === '') return { ok: false, message: 'The prompt is empty.' };
  if (patch.category !== undefined) next.category = patch.category.trim() || 'Uncategorized';
  if (patch.tags) next.tags = clean(patch.tags);
  // Only the changed fields: toggling a favorite must still work on an older entry.
  if (hasSecret(patch)) return { ok: false, message: SECRET_MESSAGE };
  const err = persist(store.items.map((i) => (i.id === id ? next : i)));
  return err ? { ok: false, message: err } : { ok: true, item: next };
}

export function deleteLibraryPrompt(id: string): { ok: boolean; message?: string } {
  const store = read();
  if (!store) return { ok: false, message: 'The Library in this browser could not be read, so nothing was changed.' };
  const err = persist(store.items.filter((i) => i.id !== id));
  return err ? { ok: false, message: err } : { ok: true };
}

/** Pure, local search: text over title, prompt text, category and tags; optional filters. */
export function searchLibrary(items: SavedPrompt[], f: { query?: string; category?: string; tag?: string; favoritesOnly?: boolean }): SavedPrompt[] {
  const q = (f.query ?? '').trim().toLowerCase();
  return items.filter((i) => {
    if (f.favoritesOnly && !i.favorite) return false;
    if (f.category && i.category !== f.category) return false;
    if (f.tag && !i.tags.includes(f.tag)) return false;
    if (!q) return true;
    return [i.title, i.prompt.userPrompt, i.prompt.systemPrompt ?? '', i.category, ...i.tags].some((t) => t.toLowerCase().includes(q));
  });
}

// Explicit "Save to Library" used from Projects, the Analyzer and Comparison. The Library entry is a
// copy: independent of any project's history.
export function saveGeneratedPrompt(title: string, userPrompt: string, source: LibrarySource = 'project'): SaveResult {
  return addLibraryPrompt({ title, prompt: { userPrompt }, source, category: source === 'project' ? 'Project prompts' : undefined });
}
