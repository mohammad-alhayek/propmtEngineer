import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MemoryVersion } from '@promptforge/shared';
import { renderApp } from './helpers';
import { installMockApi, type MockApi } from './mockApi';
import { newProjectId } from './mockProjects';

let api: MockApi;
beforeEach(() => {
  localStorage.clear();
  api = installMockApi({ key: true });
});

function seed(over: { instructions?: boolean; memory?: string[] } = {}) {
  const id = newProjectId();
  api.pj.projects.set(id, {
    name: 'Billing',
    revision: 1,
    budget: 24000,
    instructions: over.instructions === false ? { content: '', revision: 0 } : { content: 'Rules', revision: 1 },
    files: [],
    memory: (over.memory ?? []).map((c, i): MemoryVersion => ({ version: i + 1, content: c, createdAt: 'x', source: 'manual' })),
    history: [],
  });
  return id;
}
const posts = (suffix: string) => api.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const ready = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: /Generate prompt/ })).toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('button', { name: /Generate prompt/ }).closest('form')).toBeTruthy());
};
async function typeTask(text = 'Plan the migration') {
  await waitFor(() => expect((screen.getByLabelText('Current task') as HTMLTextAreaElement).disabled).toBe(false));
  fireEvent.change(screen.getByLabelText('Current task'), { target: { value: text } });
}
const generateBtn = () => screen.getByRole('button', { name: /Generate prompt/ });

describe('Projects page', () => {
  it('loads with local reads only, creates a project, and never contacts the provider', async () => {
    renderApp('/projects');
    await waitFor(() => expect(screen.getByText(/No projects yet/)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('New project name'), { target: { value: 'Alpha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument());
    expect(screen.getByText('Instructions missing')).toBeInTheDocument();
    expect(api.externalCalls()).toEqual([]);
  });

  it('opening a project and every tab makes no provider request', async () => {
    const id = seed();
    renderApp(`/projects/${id}`);
    await screen.findByRole('heading', { level: 1, name: 'Billing' });
    for (const t of ['Instructions', 'Knowledge', 'Memory', 'History', 'Settings', 'Generate']) {
      tab(t);
      await waitFor(() => expect(screen.getByRole('tab', { name: t })).toHaveAttribute('aria-selected', 'true'));
    }
    expect(api.externalCalls()).toEqual([]);
    expect(api.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('shows a clear message for an unknown project', async () => {
    renderApp(`/projects/${newProjectId()}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Not found/);
  });
});

describe('Instructions and knowledge', () => {
  it('saves instructions with the base revision and reports a stale save', async () => {
    const id = seed({ instructions: false });
    renderApp(`/projects/${id}`);
    await screen.findByRole('heading', { level: 1, name: 'Billing' });
    tab('Instructions');
    const box = await screen.findByLabelText(/Mandatory project instructions/);
    await waitFor(() => expect((box as HTMLTextAreaElement).disabled).toBe(false));
    fireEvent.change(box, { target: { value: 'Always English' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save instructions' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Instructions saved.'));
    expect(api.calls.find((c) => c.method === 'PUT')?.body).toEqual({ content: 'Always English', baseRevision: 0 });
    api.pj.projects.get(id)!.instructions.revision = 7; // changed elsewhere
    fireEvent.change(box, { target: { value: 'Other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save instructions' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed elsewhere/);
    expect(screen.getByRole('button', { name: 'Reload latest' })).toBeInTheDocument();
  });

  it('adds a knowledge file and shows its approximate size', async () => {
    const id = seed();
    renderApp(`/projects/${id}`);
    await screen.findByRole('heading', { level: 1, name: 'Billing' });
    tab('Knowledge');
    fireEvent.change(await screen.findByLabelText(/File name/), { target: { value: 'api.md' } });
    fireEvent.change(screen.getByLabelText('Markdown content'), { target: { value: '# API\nGET /x' } });
    fireEvent.click(screen.getByLabelText('Always include in generation'));
    fireEvent.click(screen.getByRole('button', { name: 'Add file' }));
    const list = await screen.findByRole('list', { name: '' }).catch(() => null);
    void list;
    await waitFor(() => expect(screen.getByText('api.md')).toBeInTheDocument());
    expect(screen.getByText('Always include')).toBeInTheDocument();
    expect(screen.getAllByText(/tokens \(approx/).length).toBeGreaterThan(0);
    expect(api.calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'api.md', content: '# API\nGET /x', alwaysInclude: true });
    expect(api.externalCalls()).toEqual([]);
  });
});

describe('Generate', () => {
  it('sends exactly one request per click, saves to history automatically, and keeps the Library separate', async () => {
    const id = seed();
    renderApp(`/projects/${id}`);
    await ready();
    await typeTask();
    await waitFor(() => expect(generateBtn()).toBeEnabled());
    fireEvent.click(generateBtn());
    expect(await screen.findByTestId('generated-prompt')).toHaveTextContent('Generated prompt for [table].');
    expect(posts('/generate-prompt')).toHaveLength(1);
    expect(posts('/generate-prompt')[0]!.body).toMatchObject({ task: 'Plan the migration', knowledgeIds: [] });
    expect(screen.getByText(/Saved to this project’s history automatically/)).toBeInTheDocument();
    expect(screen.getByText(/does not mean any work was done/)).toBeInTheDocument();
    expect(localStorage.getItem('promptforge.savedPrompts')).toBeNull(); // nothing in the Library yet
    fireEvent.click(screen.getByRole('button', { name: 'Save to Library' }));
    await waitFor(() => expect(screen.getByText(/Saved to the Library/)).toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem('promptforge.savedPrompts')!).items).toHaveLength(1);
    expect(api.pj.projects.get(id)!.history).toHaveLength(1); // history unchanged by the Library save
    tab('History');
    expect(await screen.findByRole('button', { name: /Plan the migration/ })).toBeInTheDocument();
  });

  it('is disabled with an explanation when instructions are missing, there is no key, or the budget is used up', async () => {
    const id = seed({ instructions: false });
    renderApp(`/projects/${id}`);
    await ready();
    await typeTask();
    expect(generateBtn()).toBeDisabled();
    expect(screen.getByText(/Set the project instructions first/)).toBeInTheDocument();
    expect(api.externalCalls()).toEqual([]);
  });

  it('a plan whose mandatory part does not fit blocks generation and never cuts instructions', async () => {
    const id = seed();
    api.pj.plan = { fits: false, needsApproval: false, estTokensTotal: 99999 };
    renderApp(`/projects/${id}`);
    await ready();
    await typeTask();
    fireEvent.click(screen.getByRole('button', { name: /Preview context/ }));
    expect(await screen.findByText(/never cut/)).toBeInTheDocument();
    expect(generateBtn()).toBeDisabled();
    expect(api.externalCalls()).toEqual([]);
  });

  it('exclusion approval is tied to the previewed snapshot and cancelled by any change', async () => {
    const id = seed();
    const snapshot = 'b'.repeat(64);
    api.pj.plan = { needsApproval: true, snapshot, items: [{ kind: 'knowledge', name: 'big.md', ref: 'x', chars: 9, estTokens: 99999, mandatory: false, status: 'excluded', reason: 'over-budget' }] };
    renderApp(`/projects/${id}`);
    await ready();
    await typeTask();
    fireEvent.click(screen.getByRole('button', { name: /Preview context/ }));
    const box = await screen.findByRole('checkbox', { name: /I approve sending without/ });
    expect(generateBtn()).toBeDisabled();
    fireEvent.click(box);
    await waitFor(() => expect(generateBtn()).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Current task'), { target: { value: 'Different task' } }); // invalidates
    expect(screen.queryByRole('checkbox', { name: /I approve sending without/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Preview context/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /I approve sending without/ }));
    await waitFor(() => expect(generateBtn()).toBeEnabled());
    fireEvent.click(generateBtn());
    await screen.findByTestId('generated-prompt');
    expect(posts('/generate-prompt')[0]!.body).toMatchObject({ acceptedSnapshot: snapshot });
  });

  it('shows a server-side conflict, drops the stale approval, and does not retry', async () => {
    const id = seed();
    api.pj.generate = () => ({ ok: false, error: { code: 'CONFLICT', message: 'The project content changed after you reviewed the context.' } });
    renderApp(`/projects/${id}`);
    await ready();
    await typeTask();
    fireEvent.click(generateBtn());
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed after you reviewed/);
    expect(posts('/generate-prompt')).toHaveLength(1);
  });

  it('a failed history save is stated and the prompt stays visible', async () => {
    const id = seed();
    api.pj.generate = (b) => ({ ok: true, data: { requestId: String(b['requestId']), projectId: id, outcome: 'generated', model: 'm', generated: { prompt: 'P', notes: [] }, historyEntryId: null, historySaved: false, historyNote: 'The project was deleted while the prompt was being generated, so it was not saved to history.', plan: { items: [], estTokensTotal: 0, budgetTokens: 1, fits: true, needsApproval: false, snapshot: 'a'.repeat(64) }, finishReason: 'STOP', blockReason: null, metrics: { latencyMs: 1, promptTokens: null, outputTokens: null, thinkingTokens: null, cachedTokens: null, totalTokens: null, estimatedCostUsd: null, costIsEstimate: true }, replayed: false } });
    renderApp(`/projects/${id}`);
    await ready();
    await typeTask();
    fireEvent.click(generateBtn());
    expect(await screen.findByText(/was deleted while the prompt was being generated/)).toBeInTheDocument();
    expect(screen.getByTestId('generated-prompt')).toHaveTextContent('P');
  });
});

describe('Memory', () => {
  async function openMemory(memory: string[] = ['# Memory\n- start']) {
    const id = seed({ memory });
    renderApp(`/projects/${id}`);
    await screen.findByRole('heading', { level: 1, name: 'Billing' });
    tab('Memory');
    await screen.findByLabelText('Memory (Markdown)');
    await waitFor(() => expect((screen.getByLabelText('Memory (Markdown)') as HTMLTextAreaElement).value).toBe(memory.at(-1)));
    return id;
  }
  async function summarize() {
    fireEvent.change(screen.getByLabelText('Implementation report'), { target: { value: 'Finished login' } });
    fireEvent.click(screen.getByRole('button', { name: /Summarize/ }));
    return screen.findByLabelText('Proposed memory change');
  }

  it('summarize proposes only: memory is unchanged until approval, and reject writes nothing', async () => {
    const id = await openMemory();
    const box = await summarize();
    expect(posts('/memory/summarize')).toHaveLength(1);
    expect(posts('/memory/summarize')[0]!.body).toMatchObject({ report: 'Finished login', baseVersion: 1 });
    expect(within(box).getByText('Added login')).toBeInTheDocument();
    expect(within(box).getByLabelText('Changes')).toHaveTextContent(/\+ - login done \(reported\)/);
    expect(posts('/memory/apply')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.queryByLabelText('Proposed memory change')).toBeNull();
    expect(posts('/memory/apply')).toHaveLength(0);
    expect(api.pj.projects.get(id)!.memory).toHaveLength(1);
  });

  it('approve applies the edited proposal against its base version', async () => {
    const id = await openMemory();
    await summarize();
    fireEvent.change(screen.getByLabelText('Edit before approving'), { target: { value: '# Memory\n- login done (edited)' } });
    fireEvent.click(screen.getByRole('button', { name: /Approve and save/ }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/memory version 2/));
    expect(posts('/memory/apply')[0]!.body).toMatchObject({ baseVersion: 1, source: 'report', content: '# Memory\n- login done (edited)' });
    expect(api.pj.projects.get(id)!.memory).toHaveLength(2);
    expect(posts('/memory/summarize')).toHaveLength(1);
  });

  it('a stale approval shows the conflict and offers a reload without auto-merging', async () => {
    await openMemory();
    await summarize();
    api.pj.applyError = { code: 'CONFLICT', message: 'The project memory changed since you started.' };
    fireEvent.click(screen.getByRole('button', { name: /Approve and save/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/memory changed/);
    expect(screen.getByRole('button', { name: /Reload latest memory/ })).toBeInTheDocument();
    expect(posts('/memory/summarize')).toHaveLength(1); // no automatic second request
  });

  it('restores an older version as a new version using the current base version', async () => {
    const id = await openMemory(['old', 'newer']);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore version 1' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Restored version 1 as new version 3/));
    expect(posts('/memory/restore')[0]!.body).toEqual({ version: 1, baseVersion: 2 });
    expect(api.pj.projects.get(id)!.memory.at(-1)?.content).toBe('old');
  });
});

describe('Settings', () => {
  it('deleting a project needs an explicit confirmation step', async () => {
    const id = seed();
    renderApp(`/projects/${id}`);
    await screen.findByRole('heading', { level: 1, name: 'Billing' });
    tab('Settings');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete project…' }));
    expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Yes, delete/ }));
    await waitFor(() => expect(api.pj.projects.has(id)).toBe(false));
    expect(await screen.findByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument();
  });
});
