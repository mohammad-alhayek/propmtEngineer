import type { RunResult, SavedPrompt } from '@promptforge/shared';

// Minimal typed LocalStorage wrapper for saved prompts (Phase 3). The Library UI, categories,
// search and the standalone-run cap arrive in Phase 4.
const KEY = 'promptforge.savedPrompts';
const VERSION = 1;
export const MAX_STORAGE_BYTES = 3 * 1024 * 1024;

interface Stored {
  version: number;
  items: SavedPrompt[];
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
  };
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

// Explicit "Save to Library" for a prompt generated in a project. The Library (this store) and a
// project's history are separate: saving here copies the text and never links back to the project.
export function saveGeneratedPrompt(title: string, userPrompt: string): SaveResult {
  const trimmed = title.trim();
  if (!trimmed) return { ok: false, message: 'Enter a title.' };
  const store = read();
  if (!store) return { ok: false, message: 'Saved prompts in this browser could not be read, so nothing was changed.' };
  const now = new Date().toISOString();
  const item: SavedPrompt = {
    id: crypto.randomUUID(),
    title: trimmed.slice(0, 120),
    prompt: { userPrompt },
    category: 'Project prompts',
    tags: [],
    favorite: false,
    createdAt: now,
    updatedAt: now,
  };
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
