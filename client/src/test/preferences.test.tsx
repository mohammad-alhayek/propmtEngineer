/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '../components/layout/nav';
import { ar } from '../i18n/ar';
import { en } from '../i18n/en';
import { LANG_KEY, LIGHT_QUERY, THEME_COLOR, THEME_KEY, applyToDocument, readLang, readTheme } from '../i18n/preferences';
import { translateAr } from '../i18n/serverMessages.ar';
import { renderApp, resetViewport } from './helpers';
import { installMockApi } from './mockApi';

const root = () => document.documentElement;
const language = () => screen.getByRole('combobox', { name: /^(Language|اللغة)$/ });
const theme = () => screen.getByRole('combobox', { name: new RegExp(`^(${en.shell.theme}|${ar.shell.theme})$`) });
const pick = (select: HTMLElement, value: string) => fireEvent.change(select, { target: { value } });

/** A matchMedia whose "system prefers light" answer can be changed while the app is open. */
function mockSystemTheme(initiallyLight: boolean) {
  let light = initiallyLight;
  const listeners = new Set<() => void>();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return query === LIGHT_QUERY ? light : true; // everything else: a desktop viewport
      },
      media: query,
      addEventListener: (_: string, f: () => void) => listeners.add(f),
      removeEventListener: (_: string, f: () => void) => listeners.delete(f),
    }),
  });
  return (next: boolean) => {
    light = next;
    act(() => listeners.forEach((f) => f()));
  };
}

afterEach(resetViewport);

describe('language and direction', () => {
  it('starts in English, left to right', () => {
    renderApp('/projects');
    expect(root()).toHaveAttribute('lang', 'en');
    expect(root()).toHaveAttribute('dir', 'ltr');
  });

  it('switches to Arabic right to left, persists it, and switches back', () => {
    const first = renderApp('/projects');
    pick(language(), 'ar');
    expect(root()).toHaveAttribute('lang', 'ar');
    expect(root()).toHaveAttribute('dir', 'rtl');
    expect(localStorage.getItem(LANG_KEY)).toBe('ar');
    first.unmount();

    renderApp('/projects'); // a reload keeps the choice
    expect(screen.getByRole('heading', { level: 1, name: ar.projects.title })).toBeInTheDocument();
    pick(language(), 'en');
    expect(root()).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument();
  });

  it('shows every page, its navigation and API Settings in Arabic', async () => {
    localStorage.setItem(LANG_KEY, 'ar');
    renderApp('/');
    const nav = screen.getByRole('navigation', { name: ar.shell.primaryNav });
    const headings = { projects: ar.projects.title, analyzer: ar.analyzer.title, comparison: ar.comparison.title, library: ar.library.title, playground: ar.playground.title };
    for (const item of NAV_ITEMS) {
      fireEvent.click(within(nav).getByRole('link', { name: ar.shell.nav[item.key] }));
      expect(screen.getByRole('heading', { level: 1, name: headings[item.key] })).toBeInTheDocument();
      // Every heading, button and label on the page has Arabic text (product names aside).
      const main = screen.getByRole('main');
      for (const el of main.querySelectorAll('h1, h2, button, label, legend, summary')) {
        const text = (el.textContent ?? '').trim();
        if (/[A-Za-z]{3}/.test(text)) expect(text).toMatch(/[؀-ۿ]/);
      }
    }
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ar.settings.title) }));
    expect(await screen.findByRole('dialog', { name: ar.settings.title })).toBeInTheDocument();
  });

  it('never translates what the user wrote', () => {
    renderApp('/analyzer');
    const box = screen.getByLabelText(en.analyzer.label);
    fireEvent.change(box, { target: { value: 'Summarize the Projects page. Save. Cancel.' } });
    pick(language(), 'ar');
    expect(screen.getByLabelText(ar.analyzer.label)).toHaveValue('Summarize the Projects page. Save. Cancel.');
    expect(screen.getByLabelText(ar.analyzer.label)).toHaveAttribute('dir', 'auto');
  });

  it('translates server error text, and leaves unknown text to the localized fallback', () => {
    expect(translateAr('Daily generation budget (30) reached.')).toMatch(/[؀-ۿ]/);
    expect(translateAr('a sentence nobody has ever written')).toBeNull();
  });
});

describe('theme', () => {
  it('defaults to Dark, applies and persists Light, and survives a reload', () => {
    const first = renderApp('/projects');
    expect(root()).toHaveAttribute('data-theme', 'dark');
    pick(theme(), 'light');
    expect(root()).toHaveAttribute('data-theme', 'light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    first.unmount();
    renderApp('/projects');
    expect(root()).toHaveAttribute('data-theme', 'light');
    expect(theme()).toHaveValue('light');
  });

  it('System follows the operating system, including a change while open', () => {
    const setSystemLight = mockSystemTheme(true);
    installMockApi();
    renderApp('/projects');
    pick(theme(), 'system');
    expect(root()).toHaveAttribute('data-theme', 'light');
    setSystemLight(false);
    expect(root()).toHaveAttribute('data-theme', 'dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('system');
  });

  it('ignores unreadable stored values', () => {
    localStorage.setItem(LANG_KEY, 'fr');
    localStorage.setItem(THEME_KEY, 'neon');
    expect(readLang()).toBe('en');
    expect(readTheme()).toBe('dark');
  });

  // The inline script in index.html must give the same result as the app, or the page would flash.
  const script = /<script id="preferences">([\s\S]*?)<\/script>/.exec(readFileSync(join(import.meta.dirname, '..', '..', 'index.html'), 'utf8'))?.[1] ?? '';
  const attrs = () => [root().lang, root().dir, root().dataset['theme'], document.querySelector('meta[name="theme-color"]')?.getAttribute('content')];

  it.each([
    [null, null, false],
    ['ar', 'light', false],
    ['en', 'dark', true],
    ['ar', 'system', true],
    ['en', 'system', false],
    ['xx', 'yy', true],
  ])('the pre-paint script matches the app (language %s, theme %s, system light %s)', async (lang, pref, systemLight) => {
    mockSystemTheme(systemLight);
    const meta = document.head.appendChild(document.createElement('meta'));
    meta.name = 'theme-color';
    if (lang) localStorage.setItem(LANG_KEY, lang);
    if (pref) localStorage.setItem(THEME_KEY, pref);
    const resolved = readTheme() === 'system' ? (systemLight ? 'light' : 'dark') : (readTheme() as 'light' | 'dark');
    applyToDocument(readLang(), resolved);
    const fromApp = attrs();
    root().removeAttribute('data-theme');
    root().lang = '';
    new Function(script)();
    await waitFor(() => expect(attrs()).toEqual(fromApp));
    expect(fromApp[3]).toBe(THEME_COLOR[resolved]);
    meta.remove();
  });
});
