import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '../components/layout/nav';
import { en } from '../i18n/en';
import { mockViewport, renderApp, resetViewport, ROUTE_HEADINGS } from './helpers';
import { installMockApi, type MockApi } from './mockApi';
import { installNetworkGuard } from './networkGuard';

const LOCAL_READS = ['GET /api/key/status', 'GET /api/models', 'GET /api/usage'];
const seen = (api: MockApi) => api.calls.map((c) => `${c.method} ${c.path}`);

// Regression guard only: detects fetch, XMLHttpRequest, WebSocket and sendBeacon calls made
// from script. It does not prove the absence of all possible network traffic.
describe('network guard (self-test)', () => {
  it('detects each of the four guarded APIs', () => {
    const guard = installNetworkGuard();
    void fetch('/x').catch(() => {});
    new XMLHttpRequest().open('GET', '/x');
    new XMLHttpRequest().send();
    try {
      new WebSocket('ws://127.0.0.1');
    } catch {
      /* blocked by the guard */
    }
    navigator.sendBeacon('/x');
    expect(guard.calls).toEqual(
      expect.arrayContaining(['fetch', 'XMLHttpRequest.open', 'XMLHttpRequest.send', 'WebSocket', 'sendBeacon']),
    );
    guard.restore();
  });
});

describe('no provider requests without an explicit action', () => {
  let api: MockApi;
  beforeEach(() => {
    api = installMockApi({ key: true });
  });
  afterEach(() => {
    resetViewport();
  });

  it('on load only the local read routes are called', async () => {
    renderApp('/playground');
    await waitFor(() => expect(seen(api)).toEqual(expect.arrayContaining(LOCAL_READS)));
    expect(seen(api).every((c) => LOCAL_READS.includes(c))).toBe(true);
    expect(api.externalCalls()).toEqual([]);
  });

  it('navigating every route and opening API Settings adds no provider request', async () => {
    renderApp('/');
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    for (const item of NAV_ITEMS) {
      fireEvent.click(within(nav).getByRole('link', { name: en.shell.nav[item.key] }));
      expect(screen.getByRole('heading', { level: 1, name: ROUTE_HEADINGS[item.to] })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: /API Settings/ }));
    expect(screen.getByRole('dialog', { name: 'API Settings' })).toBeInTheDocument();
    await waitFor(() => expect(api.calls.length).toBeGreaterThan(0));
    expect(api.externalCalls()).toEqual([]);
    expect(api.calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('works with the mobile drawer too', () => {
    mockViewport(false);
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(screen.getByRole('button', { name: /API Settings/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(api.externalCalls()).toEqual([]);
  });
});
