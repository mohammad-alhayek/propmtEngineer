import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fmtPct, pctDiff, runChecks, textStats, NO_CHECKS } from '../lib/compare';
import { renderApp } from './helpers';
import { installMockApi, okEvaluation, okRun, type MockApi } from './mockApi';
import { newProjectId } from './mockProjects';

let api: MockApi;
beforeEach(() => {
  localStorage.clear();
  api = installMockApi({ key: true });
});

const setPrompts = async (a: string, b: string) => {
  await waitFor(() => expect(screen.getByLabelText('Prompt A text')).toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Prompt A text'), { target: { value: a } });
  fireEvent.change(screen.getByLabelText('Prompt B text'), { target: { value: b } });
};
const tab = (n: string) => fireEvent.click(screen.getByRole('tab', { name: n }));

describe('6A local helpers', () => {
  it('counts, estimates and computes percentage differences honestly', () => {
    expect(textStats('')).toEqual({ chars: 0, lines: 0, words: 0, tokens: 0 });
    expect(textStats('one two\nthree')).toEqual({ chars: 13, lines: 2, words: 3, tokens: 4 });
    expect(pctDiff(100, 150)).toBe(50);
    expect(pctDiff(0, 5)).toBeNull();
    expect(pctDiff(null, 5)).toBeNull();
    expect(fmtPct(null)).toBe('N/A');
    expect(fmtPct(-12.34)).toBe('-12.3%');
  });
  it('runs deterministic output checks', () => {
    const c = { contains: 'ok', excludes: 'bad', maxChars: 10, validJson: true };
    expect(runChecks('{"ok":1}', c).every((x) => x.pass)).toBe(true);
    expect(runChecks('not json bad ok and way too long', c).map((x) => x.pass)).toEqual([true, false, false, false]);
    expect(runChecks('anything', NO_CHECKS)).toEqual([]);
  });
});

describe('6A local comparison', () => {
  it('shows stats, differences and line diff with zero requests, and never says shorter is better', async () => {
    renderApp('/comparison');
    await setPrompts('Write a summary\nBe brief', 'Write a summary\nBe brief\nFor [audience]');
    const table = screen.getByRole('table');
    expect(within(table).getByText(/Characters/)).toBeInTheDocument();
    expect(within(table).getAllByText(/\(\+\d/).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Line differences')).toHaveTextContent('+ For [audience]');
    expect(screen.getByText(/A shorter prompt is not a better prompt/)).toBeInTheDocument();
    expect(screen.getByText(/≈ approx\./)).toBeInTheDocument();
    expect(api.externalCalls()).toEqual([]);
    expect(api.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('shows N/A when A is empty and says so when prompts are identical', async () => {
    renderApp('/comparison');
    await setPrompts('', 'Something');
    expect(screen.getAllByText(/N\/A/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Prompt A text'), { target: { value: 'Same' } });
    fireEvent.change(screen.getByLabelText('Prompt B text'), { target: { value: 'Same' } });
    expect(screen.getByText('The two prompts are identical.')).toBeInTheDocument();
  });

  it('loads a side from the Library and from project history using local reads only', async () => {
    localStorage.setItem('promptforge.savedPrompts', JSON.stringify({ version: 1, items: [{ id: 'l1', title: 'Lib one', prompt: { userPrompt: 'FROM-LIBRARY', systemPrompt: 'sys' }, category: 'c', tags: [], favorite: false, createdAt: 'x', updatedAt: 'x' }] }));
    const pid = newProjectId();
    api.pj.projects.set(pid, { name: 'Billing', revision: 1, budget: 24000, instructions: { content: 'r', revision: 1 }, files: [], memory: [], history: [{ id: 'h1', createdAt: 'x', model: 'm', task: 'Past task', prompt: 'FROM-HISTORY', notes: [], context: { memoryVersion: 0, knowledge: [], estTokens: 1 } }] });
    renderApp('/comparison');
    await waitFor(() => expect(screen.getByLabelText('Prompt A text')).toBeInTheDocument());
    const cardA = screen.getByLabelText('Prompt A');
    fireEvent.click(within(cardA).getByLabelText('Library'));
    fireEvent.change(await within(cardA).findByLabelText('Library prompt for prompt A'), { target: { value: 'l1' } });
    expect(screen.getByLabelText('Prompt A text')).toHaveValue('FROM-LIBRARY');
    expect(within(cardA).getByText(/system prompt, which is not loaded/)).toBeInTheDocument();
    const cardB = screen.getByLabelText('Prompt B');
    fireEvent.click(within(cardB).getByLabelText('Project history'));
    // The project list arrives asynchronously: wait for the option before choosing it.
    await within(cardB).findByRole('option', { name: 'Billing' });
    fireEvent.change(within(cardB).getByLabelText('Project for prompt B'), { target: { value: pid } });
    await waitFor(() => expect(within(cardB).getByRole('option', { name: 'Past task' })).toBeInTheDocument());
    fireEvent.change(within(cardB).getByLabelText('History entry for prompt B'), { target: { value: 'h1' } });
    await waitFor(() => expect(screen.getByLabelText('Prompt B text')).toHaveValue('FROM-HISTORY'));
    expect(api.externalCalls()).toEqual([]);
    expect(api.pj.projects.get(pid)!.history).toHaveLength(1); // history is only read
  });

  it('receives a handed-over prompt without running anything and can save a side to the Library', async () => {
    renderApp('/comparison');
    await setPrompts('Prompt to keep', 'Other');
    const details = screen.getByText('Save prompt A to the Library').closest('details')!;
    fireEvent.click(within(details).getByText('Save prompt A to the Library'));
    fireEvent.click(within(details).getByRole('button', { name: 'Save to Library' }));
    await waitFor(() => expect(within(details).getByRole('status')).toHaveTextContent(/Saved to the Library/));
    const stored = JSON.parse(localStorage.getItem('promptforge.savedPrompts')!);
    expect(stored.items[0]).toMatchObject({ source: 'comparison', prompt: { userPrompt: 'Prompt to keep' } });
    expect(api.externalCalls()).toEqual([]);
  });
});

describe('6B AI comparison', () => {
  it('needs the confirmation, then sends exactly one request and labels everything subjective', async () => {
    renderApp('/comparison');
    await setPrompts('Write a summary', 'Write a 3-line summary for [audience]');
    tab('AI comparison');
    const btn = await screen.findByRole('button', { name: /Evaluate with AI/ });
    await waitFor(() => expect(screen.getByText(/Tick the confirmation/)).toBeInTheDocument());
    expect(btn).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm sending both prompts/ }));
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    expect(await screen.findByTestId('verdict')).toHaveTextContent('Prompt B is preferred');
    const calls = api.calls.filter((c) => c.path === '/api/compare/evaluate');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject({ promptA: 'Write a summary', promptB: 'Write a 3-line summary for [audience]', confirm: true });
    expect(screen.getAllByText('Subjective').length).toBeGreaterThan(0);
    expect(screen.getByText(/not based on length, speed or cost/)).toBeInTheDocument();
    expect(screen.getByText('Intent preservation')).toBeInTheDocument();
    expect(screen.getByText('Token efficiency')).toBeInTheDocument();
    expect(screen.getAllByText('Unnecessary instructions').length).toBe(2);
    expect(screen.getByText('B repeats the length rule')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Evaluate with AI/ })).toBeDisabled(); // confirmation resets: a new request needs a new confirmation
  });

  it('declares "no clear preference" and shows failures without retrying', async () => {
    renderApp('/comparison');
    await setPrompts('A text', 'B text');
    tab('AI comparison');
    api.compareEvaluate = () => Promise.resolve({ ok: true, data: okEvaluation({ assessment: { ...okEvaluation().assessment, recommendation: { verdict: 'none', reasoning: 'Different goals.' } } }) });
    fireEvent.click(await screen.findByRole('checkbox', { name: /I confirm sending both prompts/ }));
    fireEvent.click(screen.getByRole('button', { name: /Evaluate with AI/ }));
    expect(await screen.findByTestId('verdict')).toHaveTextContent('No clear preference');
    api.compareEvaluate = () => Promise.resolve({ ok: false, error: { code: 'GENERATION_INVALID', message: 'The response did not match the required structure.' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm sending both prompts/ }));
    fireEvent.click(screen.getByRole('button', { name: /Evaluate with AI/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not match/);
    expect(api.calls.filter((c) => c.path === '/api/compare/evaluate')).toHaveLength(2); // one per click, no retry
  });

  it('is blocked without a key', async () => {
    api.key = false;
    renderApp('/comparison');
    await setPrompts('A', 'B');
    tab('AI comparison');
    await waitFor(() => expect(screen.getByText(/Set an API key/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Evaluate with AI/ })).toBeDisabled();
    expect(api.externalCalls()).toEqual([]);
  });
});

describe('6C execution comparison', () => {
  async function open() {
    renderApp('/comparison');
    await setPrompts('Prompt A', 'Prompt B');
    tab('Run both');
    return screen.findByRole('button', { name: /Run both prompts/ });
  }

  it('requires explicit confirmation, then sends one run request with identical settings for both', async () => {
    const btn = await open();
    await waitFor(() => expect(screen.getByText(/Tick the confirmation/)).toBeInTheDocument());
    expect(btn).toBeDisabled();
    expect(api.externalCalls()).toEqual([]);
    fireEvent.change(screen.getByLabelText('Shared system prompt (optional, same for both)'), { target: { value: 'Be brief' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm sending both prompts to Gemini and running them/ }));
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    await screen.findByLabelText('Differences');
    const calls = api.calls.filter((c) => c.path === '/api/compare/run');
    expect(calls).toHaveLength(1);
    const body = calls[0]!.body as { a: unknown; b: unknown; config: unknown; confirm: boolean };
    expect(body.confirm).toBe(true);
    expect(body.a).toEqual({ userPrompt: 'Prompt A', systemPrompt: 'Be brief' });
    expect(body.b).toEqual({ userPrompt: 'Prompt B', systemPrompt: 'Be brief' });
    expect(screen.getByText('Cost (Estimated)')).toBeInTheDocument();
    expect(screen.getByText(/Latency \(measured\)/)).toBeInTheDocument();
    expect(screen.getByText(/Prompt tokens \(provider-reported\)/)).toBeInTheDocument();
    expect(screen.getByText(/No winner is declared from speed, tokens or cost/)).toBeInTheDocument();
    expect(screen.queryByText(/winner:/i)).toBeNull();
    expect(btn).toBeDisabled(); // confirmation resets
  });

  it('needs two requests of budget and refuses to start otherwise', async () => {
    api.usage.remaining.generation = 1;
    const btn = await open();
    await waitFor(() => expect(screen.getByText(/fewer than 2 are left today/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm sending both prompts to Gemini and running them/ }));
    expect(btn).toBeDisabled();
    expect(api.externalCalls()).toEqual([]);
  });

  it('shows a partial failure without retrying and keeps the other output', async () => {
    const btn = await open();
    const ok = okRun() as { sides: unknown[] };
    api.compareRun = () => Promise.resolve({ ok: true, data: okRun({ status: 'partial', sides: [{ ok: false, error: { code: 'PROVIDER_ERROR', message: 'The provider is temporarily unavailable.' } }, ok.sides[1]] }) });
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm sending both prompts to Gemini and running them/ }));
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    expect(await screen.findByText('Prompt A failed')).toBeInTheDocument();
    expect(screen.getByText('plain text output')).toBeInTheDocument();
    expect(screen.getByText(/Nothing was retried/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Differences')).toBeNull();
    expect(api.calls.filter((c) => c.path === '/api/compare/run')).toHaveLength(1);
  });

  it('applies local deterministic checks to each output without any request', async () => {
    const btn = await open();
    fireEvent.change(screen.getByLabelText('Output contains'), { target: { value: 'plain' } });
    fireEvent.click(screen.getByLabelText('Output is valid JSON'));
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm sending both prompts to Gemini and running them/ }));
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    const a = await screen.findByLabelText('Checks for prompt A');
    const b = screen.getByLabelText('Checks for prompt B');
    expect(a).toHaveTextContent('Fail: contains “plain”');
    expect(a).toHaveTextContent('Pass: is valid JSON');
    expect(b).toHaveTextContent('Pass: contains “plain”');
    expect(b).toHaveTextContent('Fail: is valid JSON');
    expect(api.calls.filter((c) => c.path === '/api/compare/run')).toHaveLength(1);
  });
});

describe('navigation', () => {
  it('opening Comparison and switching tabs makes no provider request', async () => {
    renderApp('/comparison');
    await setPrompts('a', 'b');
    for (const n of ['AI comparison', 'Run both', 'Local comparison']) tab(n);
    expect(api.externalCalls()).toEqual([]);
  });
});
