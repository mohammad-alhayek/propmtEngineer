import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { AppRoutes } from '../App';
import { currentMockApi, installMockApi } from './mockApi';

export function renderApp(path = '/') {
  // Every app render talks to an in-memory stand-in for the backend, never the network.
  if (!currentMockApi()) installMockApi();
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

/** Level-1 heading expected on each route. */
export const ROUTE_HEADINGS: Record<string, RegExp> = {
  '/': /Analyze and optimize prompts/,
  '/analyzer': /^Prompt Analyzer$/,
  '/builder': /^Prompt Builder$/,
  '/playground': /^Playground$/,
  '/comparison': /^Prompt Comparison$/,
  '/library': /^Prompt Library$/,
};

/**
 * jsdom has no matchMedia, so the app assumes desktop. Call this to simulate a viewport
 * (desktop = true is >= 1024px). Undo with resetViewport().
 */
export function mockViewport(desktop: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: desktop,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: () => false,
    }),
  });
}

export function resetViewport() {
  Reflect.deleteProperty(window, 'matchMedia');
}
