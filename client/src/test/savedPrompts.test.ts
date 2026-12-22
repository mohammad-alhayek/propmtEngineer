import { beforeEach, describe, expect, it } from 'vitest';
import type { RunResult } from '@promptforge/shared';
import { listSavedPrompts, MAX_STORAGE_BYTES, saveResultAsPrompt } from '../storage/savedPrompts';

const KEY = 'promptforge.savedPrompts';
const run = (over: Partial<RunResult> = {}): RunResult => ({
  id: 'run-1',
  input: { systemPrompt: 'sys', userPrompt: 'usr' },
  config: { model: 'gemini-3.1-flash-lite', temperature: 1, topP: 0.95, maxOutputTokens: 1024, thinking: { mode: 'off' } },
  responseText: 'answer',
  outcome: 'completed',
  metrics: { latencyMs: 1482, promptTokens: 28, outputTokens: 149, thinkingTokens: null, cachedTokens: null, totalTokens: 177, estimatedCostUsd: null, costIsEstimate: true },
  createdAt: '2026-12-22T10:00:00.000Z',
  ...over,
});

beforeEach(() => localStorage.clear());

describe('saved prompt storage (Phase 3)', () => {
  it('starts empty and makes no write by reading', () => {
    expect(listSavedPrompts()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('saves the prompt and its last run, newest first, and survives a re-read', () => {
    const a = saveResultAsPrompt('First', run());
    const b = saveResultAsPrompt('Second', run({ id: 'run-2' }));
    expect(a.ok && b.ok).toBe(true);
    const items = listSavedPrompts();
    expect(items.map((i) => i.title)).toEqual(['Second', 'First']);
    expect(items[1]).toMatchObject({ prompt: { systemPrompt: 'sys', userPrompt: 'usr' }, category: 'Uncategorized', tags: [], favorite: false, lastRun: { responseText: 'answer', outcome: 'completed' } });
  });

  it('keeps missing metrics as null (never zero) in the stored run', () => {
    saveResultAsPrompt('Metrics', run());
    const m = listSavedPrompts()[0]?.lastRun?.metrics;
    expect(m).toMatchObject({ thinkingTokens: null, cachedTokens: null, estimatedCostUsd: null, totalTokens: 177 });
  });

  it('trims and caps the title, rejects an empty one without writing', () => {
    expect(saveResultAsPrompt('   ', run())).toEqual({ ok: false, message: 'Enter a title.' });
    expect(localStorage.getItem(KEY)).toBeNull();
    const r = saveResultAsPrompt(`  ${'t'.repeat(200)}  `, run());
    expect(r.ok && r.item.title.length).toBe(120);
  });

  it('rejects over the 3 MB guard and leaves existing data byte-for-byte unchanged', () => {
    saveResultAsPrompt('Keep me', run());
    const before = localStorage.getItem(KEY);
    const r = saveResultAsPrompt('Too big', run({ responseText: 'x'.repeat(MAX_STORAGE_BYTES) }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/storage is full/);
    expect(localStorage.getItem(KEY)).toBe(before);
  });

  it.each([
    ['broken JSON', '{nope'],
    ['unknown version', JSON.stringify({ version: 99, items: [] })],
    ['wrong shape', JSON.stringify({ version: 1, items: 'x' })],
  ])('never overwrites unreadable data (%s)', (_n, raw) => {
    localStorage.setItem(KEY, raw);
    const r = saveResultAsPrompt('x', run());
    expect(r.ok).toBe(false);
    expect(localStorage.getItem(KEY)).toBe(raw);
    expect(listSavedPrompts()).toEqual([]);
  });

  it('reports a browser storage failure instead of throwing', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); };
    try {
      const r = saveResultAsPrompt('x', run());
      expect(!r.ok && r.message).toMatch(/refused/);
    } finally {
      Storage.prototype.setItem = original;
    }
  });

  it('stores no API key material', () => {
    saveResultAsPrompt('x', run());
    expect(localStorage.getItem(KEY)).not.toMatch(/apiKey|AIza|x-goog/i);
  });
});
