import { describe, expect, it } from 'vitest';
import { addLibraryPrompt, listSavedPrompts, saveGeneratedPrompt, updateLibraryPrompt } from '../storage/savedPrompts';

// Assembled at run time so that no key-shaped literal is committed.
const KEYS = [`AI${'za'}${'abcdefghij'.repeat(4).slice(0, 35)}`, `A${'Q.'}${'abcdefghij'.repeat(4)}`];
const stored = () => JSON.stringify({ ...localStorage });

describe.each(KEYS)('browser storage never holds a key (%#)', (key) => {
  it('rejects it in every Library field, on add and on edit', () => {
    const results = [
      saveGeneratedPrompt('t', `use ${key}`),
      saveGeneratedPrompt(key, 'x'),
      addLibraryPrompt({ title: 't', prompt: { userPrompt: 'x', systemPrompt: key }, source: 'manual' }),
      addLibraryPrompt({ title: 't', prompt: { userPrompt: 'x' }, tags: [key], source: 'manual' }),
      addLibraryPrompt({ title: 't', prompt: { userPrompt: 'x' }, category: key, source: 'manual' }),
    ];
    for (const r of results) expect(r.ok).toBe(false);
    expect(stored()).not.toContain(key);

    const ok = saveGeneratedPrompt('clean', 'clean');
    if (!ok.ok) throw new Error(ok.message);
    expect(updateLibraryPrompt(ok.item.id, { prompt: { userPrompt: key } }).ok).toBe(false);
    expect(updateLibraryPrompt(ok.item.id, { favorite: true }).ok).toBe(true);
    expect(listSavedPrompts()).toHaveLength(1);
    expect(stored()).not.toContain(key);
  });
});
