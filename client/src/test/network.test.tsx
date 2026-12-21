import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '../components/layout/nav';
import { mockViewport, renderApp, resetViewport, ROUTE_HEADINGS } from './helpers';
import { installNetworkGuard } from './networkGuard';

// Regression guard only: detects fetch, XMLHttpRequest, WebSocket and sendBeacon calls made
// from script. It does not prove the absence of all possible network traffic.
describe('network guard', () => {
  let guard: ReturnType<typeof installNetworkGuard>;
  beforeEach(() => {
    guard = installNetworkGuard();
  });
  afterEach(() => {
    guard.restore();
    resetViewport();
  });

  it('detects each of the four guarded APIs (guard self-test)', () => {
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
  });

  it('does not touch the network on load', () => {
    renderApp('/');
    expect(guard.calls).toEqual([]);
  });

  it('does not touch the network while navigating every route', () => {
    renderApp('/');
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    for (const item of NAV_ITEMS) {
      fireEvent.click(within(nav).getByRole('link', { name: item.label }));
      // Confirms the navigation actually happened, so the check above is not vacuous.
      expect(
        screen.getByRole('heading', { level: 1, name: ROUTE_HEADINGS[item.to] }),
      ).toBeInTheDocument();
    }
    expect(guard.calls).toEqual([]);
  });

  it('does not touch the network when using the mobile drawer and API Settings', () => {
    mockViewport(false);
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(screen.getByRole('button', { name: /API Settings/ }));
    expect(screen.getByRole('dialog', { name: 'API Settings' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(guard.calls).toEqual([]);
  });
});
