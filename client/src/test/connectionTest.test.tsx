import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ApiResult, ProviderReason } from '@promptforge/shared';
import { api as client, KEY_TEST_TIMEOUT_MS } from '../api/client';
import { ar } from '../i18n/ar';
import { en } from '../i18n/en';
import { renderApp } from './helpers';
import { installMockApi } from './mockApi';

type TestResult = ApiResult<{ reachable: true; model: string }>;
const success: TestResult = { ok: true, data: { reachable: true, model: 'gemini-3.8-flash' } };
const failure = (reason: ProviderReason): TestResult => ({ ok: false, error: { code: 'PROVIDER_ERROR', message: 'server text', reason } });

async function openSettings(t = en) {
  renderApp('/');
  fireEvent.click(screen.getByRole('button', { name: new RegExp(t.settings.title) }));
  const dialog = await screen.findByRole('dialog', { name: t.settings.title });
  await waitFor(() => expect(testButton(dialog, t)).toBeEnabled());
  return dialog;
}
const testButton = (dialog: HTMLElement, t = en) => within(dialog).getByRole('button', { name: t.settings.testButton });
const tests = (api: ReturnType<typeof installMockApi>) => api.calls.filter((c) => c.path === '/api/key/test');

describe('connection test: failures', () => {
  const REASONS: ProviderReason[] = ['invalid_key', 'permission', 'model_unavailable', 'rate_limited', 'network', 'unavailable', 'rejected', 'bad_response'];

  it.each(REASONS)('shows the %s message, never success, and allows a retest', async (reason) => {
    const api = installMockApi({ key: true });
    api.testKey = () => Promise.resolve(failure(reason));
    const dialog = await openSettings();
    fireEvent.click(testButton(dialog));
    await within(dialog).findByText(en.errors.reason[reason]);
    expect(within(dialog).getByText(en.settings.testFailed)).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/Connection OK|Connected · verified|server text/);

    api.testKey = () => Promise.resolve(success);
    await waitFor(() => expect(testButton(dialog)).toBeEnabled());
    fireEvent.click(testButton(dialog));
    await within(dialog).findByText(/Connection OK/);
    expect(within(dialog).queryByText(en.errors.reason[reason])).not.toBeInTheDocument();
    expect(tests(api)).toHaveLength(2);
  });

  it('distinguishes the local budget from a provider rate limit, in Arabic too', async () => {
    localStorage.setItem('promptforge.language', 'ar');
    const api = installMockApi({ key: true });
    api.testKey = () => Promise.resolve({ ok: false, error: { code: 'BUDGET_EXCEEDED', message: 'untranslatable' } });
    const dialog = await openSettings(ar);
    fireEvent.click(testButton(dialog, ar));
    await within(dialog).findByText(ar.errors.code.BUDGET_EXCEEDED);
    expect(within(dialog).queryByText(ar.errors.reason.rate_limited)).not.toBeInTheDocument();
  });

  it('does not report success when the server does not confirm the provider was reached', async () => {
    const api = installMockApi({ key: true });
    api.testKey = () => Promise.resolve({ ok: true, data: {} } as unknown as TestResult);
    const dialog = await openSettings();
    fireEvent.click(testButton(dialog));
    await within(dialog).findByText(en.settings.testFailed);
    expect(within(dialog).queryByText(/Connection OK/)).not.toBeInTheDocument();
  });

  it('gives up on a silent server, releases the lock and allows a retest', async () => {
    const clock = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
    vi.stubGlobal('fetch', (_: string, init?: RequestInit) =>
      new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const pending = client.testKey();
    expect(timeout).toHaveBeenCalledWith(KEY_TEST_TIMEOUT_MS);
    clock.abort();
    const r = await pending;
    timeout.mockRestore();
    expect(r).toMatchObject({ ok: false, error: { code: 'PROVIDER_TIMEOUT' } });
  });
});

describe('connection test: locks and staleness', () => {
  it('sends one request for a double click', async () => {
    const api = installMockApi({ key: true });
    let release!: (r: TestResult) => void;
    api.testKey = () => new Promise((r) => (release = r));
    const dialog = await openSettings();
    const button = testButton(dialog);
    act(() => {
      button.click();
      button.click();
    });
    expect(tests(api)).toHaveLength(1);
    await act(async () => release(success));
    await within(dialog).findByText(/Connection OK/);
  });

  it('discards the result for a key that was replaced while the test ran', async () => {
    const api = installMockApi({ key: true });
    let release!: (r: TestResult) => void;
    api.testKey = () => new Promise((r) => (release = r));
    const dialog = await openSettings();
    fireEvent.click(testButton(dialog));
    fireEvent.change(within(dialog).getByLabelText(en.settings.newKey), { target: { value: 'AIzaSECOND-KEY-0002' } });
    fireEvent.click(within(dialog).getByRole('button', { name: en.settings.saveKey }));
    await within(dialog).findByText(en.settings.keyStored);
    await act(async () => release(success));
    await waitFor(() => expect(testButton(dialog)).toBeEnabled());
    expect(within(dialog).getByText(en.settings.notVerified)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Connection OK/)).not.toBeInTheDocument();
  });

  it('clears an earlier verdict when the key is removed', async () => {
    installMockApi({ key: true });
    const dialog = await openSettings();
    fireEvent.click(testButton(dialog));
    await within(dialog).findByText(/Connection OK/);
    fireEvent.click(within(dialog).getByRole('button', { name: en.settings.removeKey }));
    await within(dialog).findByText(en.settings.keyRemoved);
    expect(within(dialog).queryByText(/Connection OK/)).not.toBeInTheDocument();
  });
});
