import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ApiResult, GenerateRequest, GenerateResult } from '@promptforge/shared';
import { installMockApi, makeUsage, okResult } from './mockApi';
import { renderApp } from './helpers';

const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function ready() {
  renderApp('/playground');
  await waitFor(() => expect(screen.getByLabelText('Model')).not.toBeDisabled());
}
const runButton = () => screen.getByRole('button', { name: /Run|Running/ });

describe('Playground gating', () => {
  it('makes no provider request on load and explains why Run is disabled', async () => {
    const api = installMockApi(); // no key
    await ready();
    expect(api.externalCalls()).toEqual([]);
    expect(runButton()).toBeDisabled();
    expect(screen.getByText(/Set an API key/)).toBeInTheDocument();
  });

  it('needs a prompt, then enables', async () => {
    installMockApi({ key: true });
    await ready();
    expect(runButton()).toBeDisabled();
    type('User prompt', 'hello');
    expect(runButton()).toBeEnabled();
  });

  it.each([
    ['blocked usage', makeUsage({ state: 'blocked' }), /blocked or unreliable/],
    ['no budget left', makeUsage({ remaining: { generation: 0, nonGeneration: 5 } }), /budget is used up/],
  ])('disables Run with %s', async (_n, usage, text) => {
    installMockApi({ key: true, usage });
    await ready();
    type('User prompt', 'hello');
    expect(runButton()).toBeDisabled();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('defaults max output tokens to the configured default', async () => {
    installMockApi({ key: true });
    await ready();
    expect(screen.getByLabelText('Max output tokens')).toHaveValue(1024);
  });
});

describe('model-specific controls', () => {
  it('a model that ignores sampling disables temperature/top P and says they are not sent; thinking levels are offered', async () => {
    installMockApi({ key: true });
    await ready();
    expect(screen.getByLabelText('Model')).toHaveValue('gemini-3.8-flash');
    expect(screen.getByLabelText('Temperature')).toBeDisabled();
    expect(screen.getByLabelText('Top P')).toBeDisabled();
    expect(screen.getAllByText(/Not sent: Google documents that this model ignores/)).toHaveLength(2);
    const think = screen.getByLabelText('Thinking');
    expect(think).toBeEnabled();
    expect(within(think).getAllByRole('option').map((o) => o.textContent)).toEqual(['Provider default (no control sent)', 'Level: low', 'Level: medium', 'Level: high']);
    expect(screen.getByText(/cannot turn thinking off/)).toBeInTheDocument();
  });

  it('an unverified model keeps sampling enabled with a caveat and disables thinking control', async () => {
    installMockApi({ key: true });
    await ready();
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'gemini-3.1-flash-lite' } });
    expect(screen.getByLabelText('Temperature')).toBeEnabled();
    expect(screen.getByText(/not confirmed in Google’s docs/)).toBeInTheDocument();
    expect(screen.getByLabelText('Thinking')).toBeDisabled();
    expect(screen.getByText(/supported levels are not verified, so the provider default applies/)).toBeInTheDocument();
  });

  it('resets the thinking choice when switching to a model without levels', async () => {
    const api = installMockApi({ key: true });
    await ready();
    fireEvent.change(screen.getByLabelText('Thinking'), { target: { value: 'high' } });
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'gemini-3.1-flash-lite' } });
    type('User prompt', 'hi');
    fireEvent.click(runButton());
    await screen.findByText('Hello from the mock');
    expect((api.externalCalls()[0]?.body as GenerateRequest).config.thinking).toEqual({ mode: 'off' });
  });
});

describe('running a prompt', () => {
  it('sends system and user prompts separately with a fresh request id and the chosen settings', async () => {
    const api = installMockApi({ key: true });
    await ready();
    type(/System prompt/, 'be terse');
    type('User prompt', 'say hi');
    fireEvent.change(screen.getByLabelText('Thinking'), { target: { value: 'low' } });
    fireEvent.change(screen.getByLabelText('Max output tokens'), { target: { value: '300' } });
    fireEvent.click(runButton());
    await screen.findByText('Hello from the mock');
    const req = api.externalCalls()[0]?.body as GenerateRequest;
    expect(req.input).toEqual({ systemPrompt: 'be terse', userPrompt: 'say hi' });
    expect(req.config).toMatchObject({ model: 'gemini-3.8-flash', maxOutputTokens: 300, thinking: { mode: 'level', level: 'low' } });
    expect(req.requestId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('allows only one submission while running, and disables the controls', async () => {
    const api = installMockApi({ key: true });
    let release!: (r: ApiResult<GenerateResult>) => void;
    api.generate = () => new Promise((r) => { release = r; });
    await ready();
    type('User prompt', 'hi');
    fireEvent.click(runButton());
    fireEvent.click(runButton());
    fireEvent.submit(screen.getByRole('form', { name: 'Prompt and settings' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Running…' })).toBeDisabled());
    expect(screen.getByLabelText('User prompt')).toBeDisabled();
    expect(screen.getByLabelText('Model')).toBeDisabled();
    expect(screen.getByText(/counted whatever happens|counted against your budget|counted whatever/i)).toBeInTheDocument();
    release({ ok: true, data: okResult() });
    await screen.findByText('Hello from the mock');
    expect(api.externalCalls()).toHaveLength(1);
  });

  it('shows metrics with provenance and an Estimated cost', async () => {
    installMockApi({ key: true });
    await ready();
    type('User prompt', 'hi');
    fireEvent.click(runButton());
    const panel = await screen.findByLabelText('Metrics');
    expect(panel).toHaveTextContent('812 ms');
    expect(panel).toHaveTextContent('Measured by the backend');
    expect(panel).toHaveTextContent('Provider-reported');
    expect(panel).toHaveTextContent('≈ $0.000123 (Estimated)');
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(await screen.findByText(/29 left today/)).toBeInTheDocument();
  });

  it('shows N/A (never 0 or a made-up cost) for missing metrics', async () => {
    const api = installMockApi({ key: true });
    api.generate = async () => ({ ok: true, data: okResult({ metrics: { latencyMs: 5, promptTokens: 10, outputTokens: null, thinkingTokens: null, cachedTokens: null, totalTokens: null, estimatedCostUsd: null, costIsEstimate: true } }) });
    await ready();
    type('User prompt', 'hi');
    fireEvent.click(runButton());
    const panel = await screen.findByLabelText('Metrics');
    expect(within(panel).getAllByText('N/A')).toHaveLength(5);
    expect(panel).not.toHaveTextContent('$');
    expect(panel).toHaveTextContent(/cost estimate needs prompt, output, thinking and cached/);
  });

  it('shows what was actually sent, including parameters the model ignores', async () => {
    const api = installMockApi({ key: true });
    api.generate = async () => ({ ok: true, data: okResult({ appliedConfig: { model: 'gemini-3.8-flash', temperature: null, topP: null, maxOutputTokens: 1024, thinking: { mode: 'off' } } }) });
    await ready();
    type('User prompt', 'hi');
    fireEvent.click(runButton());
    await screen.findByText(/temperature not sent; top P not sent/);
    expect(screen.getByText(/thinking provider default/)).toBeInTheDocument();
  });
});

describe('response states', () => {
  async function runWith(data: Partial<GenerateResult>) {
    const api = installMockApi({ key: true });
    api.generate = async () => ({ ok: true, data: okResult(data) });
    await ready();
    type('User prompt', 'hi');
    fireEvent.click(runButton());
  }

  it('a blocked response is unmistakable, has no text area and cannot be saved', async () => {
    await runWith({ outcome: 'blocked', responseText: '', blockReason: 'SAFETY', finishReason: null });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Blocked');
    expect(alert).toHaveTextContent(/No response was generated/);
    expect(alert).toHaveTextContent('SAFETY');
    expect(alert).toHaveTextContent(/counted against your budget/);
    expect(screen.queryByTestId('response-text')).toBeNull();
    expect(screen.queryByText('Completed')).toBeNull();
    expect(screen.queryByText(/Save to saved prompts/)).toBeNull();
  });

  it('truncated and incomplete output are flagged as partial', async () => {
    await runWith({ outcome: 'truncated', responseText: 'part', finishReason: 'MAX_TOKENS' });
    expect(await screen.findByText(/text below is partial/)).toBeInTheDocument();
    expect(screen.queryByText('Completed')).toBeNull();
  });

  it('renders response text as plain text, not HTML', async () => {
    await runWith({ responseText: '<img src=x onerror=alert(1)> **bold**' });
    const pre = await screen.findByTestId('response-text');
    expect(pre.querySelector('img')).toBeNull();
    expect(pre.textContent).toContain('<img src=x');
  });
});

describe('error states', () => {
  async function fail(code: string, message: string) {
    const api = installMockApi({ key: true });
    api.generate = async () => ({ ok: false, error: { code: code as never, message } });
    await ready();
    type('User prompt', 'hi');
    fireEvent.click(runButton());
    return api;
  }

  it('a timeout says it was counted, is not retried, and re-running is a new explicit request', async () => {
    const api = await fail('PROVIDER_TIMEOUT', 'No answer within 60 s. The request may still be processed by the provider and is counted against your budget.');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No answer in time');
    expect(alert).toHaveTextContent(/not retried automatically/);
    await new Promise((r) => setTimeout(r, 50));
    expect(api.externalCalls()).toHaveLength(1);
    fireEvent.click(runButton());
    await waitFor(() => expect(api.externalCalls()).toHaveLength(2));
    const [a, b] = api.externalCalls().map((c) => (c.body as GenerateRequest).requestId);
    expect(a).not.toBe(b);
  });

  it.each([
    ['BUDGET_EXCEEDED', 'Daily budget reached'],
    ['PROVIDER_ERROR', 'Provider error'],
    ['USAGE_FILE_CORRUPT', 'Usage tracking blocked'],
    ['BUSY', 'Busy'],
  ])('%s shows its own title', async (code, title) => {
    await fail(code, 'Something specific.');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent('Something specific.');
  });

  it('a request failure leaves the form usable', async () => {
    await fail('PROVIDER_ERROR', 'The provider is temporarily unavailable.');
    await screen.findByRole('alert');
    expect(screen.getByLabelText('User prompt')).toBeEnabled();
    expect(runButton()).toBeEnabled();
  });

  it('client-side range errors never reach the server', async () => {
    const api = installMockApi({ key: true });
    await ready();
    type('User prompt', 'hi');
    fireEvent.change(screen.getByLabelText('Max output tokens'), { target: { value: '99999999' } });
    fireEvent.click(runButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/Max output tokens must be/);
    expect(api.externalCalls()).toEqual([]);
  });
});

describe('save to saved prompts', () => {
  it('stores the prompt and the last run in LocalStorage', async () => {
    installMockApi({ key: true });
    await ready();
    type(/System prompt/, 'sys');
    type('User prompt', 'usr');
    fireEvent.click(runButton());
    await screen.findByText('Hello from the mock');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a title.');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My prompt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Saved as “My prompt”/);
    const stored = JSON.parse(localStorage.getItem('promptforge.savedPrompts') ?? '{}');
    expect(stored.items[0]).toMatchObject({ title: 'My prompt', prompt: { systemPrompt: 'sys', userPrompt: 'usr' }, lastRun: { responseText: 'Hello from the mock', outcome: 'completed' } });
    expect(JSON.stringify(stored)).not.toMatch(/AIza|apiKey/);
  });

  it('rejects the save with a clear message when storage is full, without changing anything', async () => {
    installMockApi({ key: true });
    const big = JSON.stringify({ version: 1, items: [{ pad: 'x'.repeat(1_600_000) }] });
    localStorage.setItem('promptforge.savedPrompts', big);
    await ready();
    type('User prompt', 'usr');
    fireEvent.click(runButton());
    await screen.findByText('Hello from the mock');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/storage is full/);
    expect(localStorage.getItem('promptforge.savedPrompts')).toBe(big);
  });

  it('does not overwrite stored data it cannot read', async () => {
    installMockApi({ key: true });
    localStorage.setItem('promptforge.savedPrompts', '{broken');
    await ready();
    type('User prompt', 'usr');
    fireEvent.click(runButton());
    await screen.findByText('Hello from the mock');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be read/);
    expect(localStorage.getItem('promptforge.savedPrompts')).toBe('{broken');
  });
});
