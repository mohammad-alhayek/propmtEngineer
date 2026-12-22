import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { makeUsage, installMockApi } from './mockApi';
import { renderApp } from './helpers';

const KEY = 'AIzaSENTINEL-CLIENT-KEY-0001';
async function openSettings() {
  renderApp('/');
  fireEvent.click(screen.getByRole('button', { name: /API Settings/ }));
  const dialog = await screen.findByRole('dialog', { name: 'API Settings' });
  await waitFor(() => expect(within(dialog).getByText(/Usage today/)).toBeInTheDocument());
  return dialog;
}

describe('API Settings: key', () => {
  it('sends the key once, clears the field, and never shows it again', async () => {
    const api = installMockApi();
    const dialog = await openSettings();
    const input = within(dialog).getByLabelText('New key') as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input).toHaveAttribute('autocomplete', 'off');
    fireEvent.change(input, { target: { value: KEY } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save key' }));
    await within(dialog).findByText(/not been verified yet/);
    expect(input.value).toBe('');
    expect(document.body.textContent).not.toContain(KEY);
    expect(localStorage.length).toBe(0); // the key is never persisted client-side
    const put = api.calls.find((c) => c.method === 'PUT' && c.path === '/api/key');
    expect(put?.body).toEqual({ apiKey: KEY });
    expect(put?.headers['X-PromptForge']).toBe('1');
    expect(within(dialog).getByText('Key set (not verified)')).toBeInTheDocument();
  });

  it('save is disabled for a too-short key; remove clears the status', async () => {
    installMockApi({ key: true });
    const dialog = await openSettings();
    fireEvent.change(within(dialog).getByLabelText('New key'), { target: { value: 'abc' } });
    expect(within(dialog).getByRole('button', { name: 'Save key' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove key' }));
    await within(dialog).findByText(/Key removed/);
    expect(within(dialog).getByText('No key')).toBeInTheDocument();
  });
});

describe('API Settings: connection test', () => {
  it('is disabled without a key and never runs on its own', async () => {
    const api = installMockApi();
    const dialog = await openSettings();
    expect(within(dialog).getByRole('button', { name: 'Test connection' })).toBeDisabled();
    expect(api.externalCalls()).toHaveLength(0);
  });

  it('runs exactly once per click, labelled non-generation, and reports the result', async () => {
    const api = installMockApi({ key: true });
    let release!: () => void;
    api.testKey = () => new Promise((r) => { release = () => r({ ok: true, data: { reachable: true, model: 'gemini-3.8-flash' } }); });
    const dialog = await openSettings();
    expect(dialog).toHaveTextContent(/one model-metadata request/);
    expect(dialog).toHaveTextContent(/does not generate text/);
    const btn = within(dialog).getByRole('button', { name: 'Test connection' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Testing…' })).toBeDisabled());
    release();
    await within(dialog).findByText(/Connection OK/);
    // Regression: the dialog's own status badge must follow the test result, not stay on 'not verified'.
    expect(within(dialog).getByText(/Connected · verified \(gemini-3.8-flash\)/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Key set (not verified)')).toBeNull();
    expect(api.calls.filter((c) => c.path === '/api/key/test')).toHaveLength(1);
    expect(screen.getAllByText('Connected').length).toBeGreaterThan(0);
  });

  it('shows a sanitized provider failure', async () => {
    const api = installMockApi({ key: true });
    api.testKey = () => Promise.resolve({ ok: false, error: { code: 'PROVIDER_ERROR', message: 'The provider rejected the API key or the request is not permitted.' } }) as never;
    const dialog = await openSettings();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/rejected the API key/);
    expect(screen.getAllByText('Test failed').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('Connection test failed')).toBeInTheDocument();
    expect(within(dialog).queryByText('Key set (not verified)')).toBeNull();
  });

  it('is blocked when the non-generation budget is used up', async () => {
    installMockApi({ key: true, usage: makeUsage({ remaining: { generation: 30, nonGeneration: 0 } }) });
    const dialog = await openSettings();
    expect(within(dialog).getByRole('button', { name: 'Test connection' })).toBeDisabled();
    expect(dialog).toHaveTextContent(/non-generation budget is used up/);
  });
});

describe('connection status synchronisation', () => {
  it('a new or removed key resets a previous verification', async () => {
    installMockApi({ key: true });
    const dialog = await openSettings();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    await within(dialog).findByText(/Connected · verified/);
    fireEvent.change(within(dialog).getByLabelText('New key'), { target: { value: KEY } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save key' }));
    await within(dialog).findByText('Key set (not verified)');
    expect(screen.getAllByText('Key set · not verified').length).toBeGreaterThan(0);
  });
  it('the sidebar and the dialog show the same verified state', async () => {
    installMockApi({ key: true });
    const dialog = await openSettings();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    await within(dialog).findByText(/Connected · verified/);
    expect(screen.getAllByText('Connected').length).toBeGreaterThan(0);
  });
});

describe('API Settings: usage and budgets', () => {
  it('shows request counts, labels cost as estimated, and saves settings', async () => {
    const usage = makeUsage();
    usage.today.generation.requests = 4;
    usage.today.estimatedCostUsd = 0.0012;
    const api = installMockApi({ usage });
    const dialog = await openSettings();
    expect(dialog).toHaveTextContent('4 of 30');
    expect(dialog).toHaveTextContent('(Estimated)');
    expect(dialog).toHaveTextContent(/not a spending limit/);
    fireEvent.change(within(dialog).getByLabelText('Non-generation / day'), { target: { value: '7' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save settings' }));
    await within(dialog).findByText('Settings saved.');
    expect(api.calls.find((c) => c.method === 'PUT' && c.path === '/api/usage/settings')?.body).toMatchObject({ nonGenerationBudget: 7, generationBudget: 30, defaultMaxOutputTokens: 1024 });
  });

  it('shows N/A (not $0) when no request had usable cost data', async () => {
    const usage = makeUsage();
    usage.today.missingMetrics.cost = 2;
    installMockApi({ usage });
    const dialog = await openSettings();
    expect(dialog).toHaveTextContent(/Estimated cost today\s*N\/A/);
    expect(dialog).toHaveTextContent(/2 request\(s\) today had no usable cost data/);
  });

  it('a blocked usage file disables settings and offers a confirmed reset', async () => {
    const api = installMockApi({ key: true, usage: makeUsage({ state: 'blocked' }) });
    const dialog = await openSettings();
    expect(within(dialog).getByText(/Blocked \(corrupt file\)/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save settings' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Test connection' })).toBeDisabled();
    const reset = within(dialog).getByRole('button', { name: 'Reset usage tracking' });
    expect(reset).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(reset);
    await within(dialog).findByText(/Usage tracking was reset/);
    expect(api.calls.some((c) => c.path === '/api/usage/reset' && (c.body as { confirm: boolean }).confirm)).toBe(true);
  });

  it('warns when requests have unconfirmed outcomes', async () => {
    const usage = makeUsage({ orphans: 1 });
    usage.today.generation.ambiguous = 1;
    installMockApi({ usage });
    const dialog = await openSettings();
    expect(dialog).toHaveTextContent(/timeout does not prove the provider stopped/);
    expect(dialog).toHaveTextContent(/counted as used/);
  });
});

describe('server unreachable', () => {
  it('says so in the dialog and the sidebar, and does not pretend to know the key state', async () => {
    const api = installMockApi();
    api.unreachable = true;
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: /API Settings/ }));
    expect(await screen.findByText(/Cannot reach the local PromptForge server/)).toBeInTheDocument();
    expect(screen.getAllByText('Server unreachable').length).toBeGreaterThan(0);
  });
});
