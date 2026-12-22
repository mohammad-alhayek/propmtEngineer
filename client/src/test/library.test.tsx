import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SavedPrompt } from '@promptforge/shared';
import { MAX_STORAGE_BYTES, addLibraryPrompt, deleteLibraryPrompt, listSavedPrompts, saveResultAsPrompt, searchLibrary, updateLibraryPrompt } from '../storage/savedPrompts';
import { renderApp } from './helpers';
import { installMockApi, okResult, type MockApi } from './mockApi';
import { newProjectId } from './mockProjects';

const KEY = 'promptforge.savedPrompts';
const item = (over: Partial<SavedPrompt> = {}): SavedPrompt => ({ id: crypto.randomUUID(), title: 'T', prompt: { userPrompt: 'P' }, category: 'Uncategorized', tags: [], favorite: false, createdAt: 'x', updatedAt: 'x', ...over });
let api: MockApi;
beforeEach(() => {
  localStorage.clear();
  api = installMockApi({ key: true });
});

describe('Library storage', () => {
  it('keeps Phase 3 data readable and adds, updates, favorites and deletes', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, items: [item({ id: 'old', title: 'Old save' })] })); // no `source` field
    expect(listSavedPrompts().map((i) => i.title)).toEqual(['Old save']);
    const r = addLibraryPrompt({ title: ' New ', prompt: { userPrompt: 'Body' }, tags: ['a', ' a ', 'b', ''], category: ' Docs ', source: 'manual' });
    expect(r.ok && r.item).toMatchObject({ title: 'New', category: 'Docs', tags: ['a', 'b'], source: 'manual' });
    expect(listSavedPrompts()).toHaveLength(2);
    expect(updateLibraryPrompt('old', { favorite: true }).ok).toBe(true);
    expect(listSavedPrompts().find((i) => i.id === 'old')?.favorite).toBe(true);
    expect(updateLibraryPrompt('missing', { title: 'x' }).ok).toBe(false);
    expect(deleteLibraryPrompt('old').ok).toBe(true);
    expect(listSavedPrompts().map((i) => i.title)).toEqual(['New']);
  });

  it('rejects empty titles and empty prompts, and a playground save still works', () => {
    expect(addLibraryPrompt({ title: '', prompt: { userPrompt: 'x' }, source: 'manual' }).ok).toBe(false);
    expect(addLibraryPrompt({ title: 't', prompt: { userPrompt: '  ' }, source: 'manual' }).ok).toBe(false);
    const run = { id: 'r', input: { userPrompt: 'Run me' }, config: { model: 'm', temperature: 1, topP: 1, maxOutputTokens: 5 }, responseText: 'out', outcome: 'completed' as const, metrics: okResult().metrics, createdAt: 'x' };
    const s = saveResultAsPrompt('From playground', run);
    expect(s.ok && s.item.source).toBe('playground');
    expect(listSavedPrompts()[0]?.lastRun?.responseText).toBe('out');
  });

  it('refuses a write that would exceed the cap and changes nothing', () => {
    expect(addLibraryPrompt({ title: 'ok', prompt: { userPrompt: 'small' }, source: 'manual' }).ok).toBe(true);
    const before = localStorage.getItem(KEY);
    const r = addLibraryPrompt({ title: 'huge', prompt: { userPrompt: 'x'.repeat(MAX_STORAGE_BYTES) }, source: 'manual' });
    expect(r.ok).toBe(false);
    expect(localStorage.getItem(KEY)).toBe(before);
    const first = listSavedPrompts()[0]!;
    expect(updateLibraryPrompt(first.id, { prompt: { userPrompt: 'x'.repeat(MAX_STORAGE_BYTES) } }).ok).toBe(false);
    expect(localStorage.getItem(KEY)).toBe(before);
  });

  it('never overwrites unreadable data', () => {
    localStorage.setItem(KEY, '{broken');
    expect(addLibraryPrompt({ title: 't', prompt: { userPrompt: 'x' }, source: 'manual' }).ok).toBe(false);
    expect(updateLibraryPrompt('a', { favorite: true }).ok).toBe(false);
    expect(deleteLibraryPrompt('a').ok).toBe(false);
    expect(localStorage.getItem(KEY)).toBe('{broken');
  });

  it('searches title, text, category and tags and filters', () => {
    const items = [item({ title: 'Billing prompt', tags: ['finance'], category: 'Work', favorite: true }), item({ title: 'Poem', prompt: { userPrompt: 'roses are red' }, category: 'Fun' })];
    expect(searchLibrary(items, { query: 'billing' })).toHaveLength(1);
    expect(searchLibrary(items, { query: 'ROSES' })).toHaveLength(1);
    expect(searchLibrary(items, { query: 'finance' })).toHaveLength(1);
    expect(searchLibrary(items, { category: 'Fun' })).toHaveLength(1);
    expect(searchLibrary(items, { favoritesOnly: true })).toHaveLength(1);
    expect(searchLibrary(items, { tag: 'finance', query: 'poem' })).toHaveLength(0);
  });
});

describe('Library page', () => {
  it('creates, searches, favorites, edits and deletes with confirmation, with no provider request', async () => {
    renderApp('/library');
    await screen.findByText(/The Library is empty/);
    fireEvent.click(screen.getByRole('button', { name: 'New prompt' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Billing helper' } });
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'Summarize invoices' } });
    fireEvent.change(screen.getByLabelText('Category', { selector: 'input' }), { target: { value: 'Work' } });
    fireEvent.change(screen.getByLabelText('Tags (comma-separated)'), { target: { value: 'finance, weekly' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Billing helper')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'nomatch' } });
    expect(screen.queryByText('Billing helper')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'weekly' } });
    expect(screen.getByText('Billing helper')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Favorite Billing helper' }));
    expect(screen.getByText(/★ Billing helper/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Favorites only'));
    expect(screen.getByText(/★ Billing helper/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Billing helper' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Billing v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Billing v2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Billing v2' }));
    expect(listSavedPrompts()).toHaveLength(1); // not yet: needs the confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete Billing v2' }));
    await waitFor(() => expect(listSavedPrompts()).toHaveLength(0));
    expect(api.externalCalls()).toEqual([]);
    expect(api.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('shows a clear error and keeps data when storage is unreadable', async () => {
    localStorage.setItem(KEY, '{broken');
    renderApp('/library');
    expect(await screen.findByText('Library unreadable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New prompt' })).toBeDisabled();
    expect(localStorage.getItem(KEY)).toBe('{broken');
  });

  it('adds a Library prompt to any project as a knowledge file, independent of that project afterwards', async () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, items: [item({ id: 'a', title: 'Reusable', prompt: { userPrompt: 'Reuse this text' } })] }));
    const pid = newProjectId();
    api.pj.projects.set(pid, { name: 'Other project', revision: 1, budget: 24000, instructions: { content: 'r', revision: 1 }, files: [], memory: [], history: [] });
    renderApp('/library');
    const card = (await screen.findByText('Reusable')).closest('li')!;
    fireEvent.change(await within(card).findByLabelText('Project for Reusable'), { target: { value: pid } });
    fireEvent.click(within(card).getByRole('button', { name: /Add Reusable to the selected project/ }));
    await waitFor(() => expect(api.pj.projects.get(pid)!.files).toHaveLength(1));
    expect(api.pj.projects.get(pid)!.files[0]).toMatchObject({ content: 'Reuse this text', alwaysInclude: false });
    expect(listSavedPrompts()).toHaveLength(1);
    expect(api.externalCalls()).toEqual([]);
  });

  it('deleting project history does not touch the Library', async () => {
    const pid = newProjectId();
    api.pj.projects.set(pid, { name: 'P', revision: 1, budget: 24000, instructions: { content: 'r', revision: 1 }, files: [], memory: [], history: [{ id: 'h1', createdAt: 'x', model: 'm', task: 'Task', prompt: 'Gen', notes: [], context: { memoryVersion: 0, knowledge: [], estTokens: 1 } }] });
    renderApp(`/projects/${pid}`);
    await screen.findByRole('heading', { level: 1, name: 'P' });
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    fireEvent.click(await screen.findByRole('button', { name: /Task/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));
    await waitFor(() => expect(listSavedPrompts()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Delete from history…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete from history' }));
    await waitFor(() => expect(api.pj.projects.get(pid)!.history).toHaveLength(0));
    expect(listSavedPrompts()).toHaveLength(1);
  });
});
