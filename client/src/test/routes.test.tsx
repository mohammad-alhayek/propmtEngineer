import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '../components/layout/nav';
import { en } from '../i18n/en';
import { renderApp, ROUTE_HEADINGS } from './helpers';

const h1 = (name: RegExp | string) => screen.getByRole('heading', { level: 1, name });
const primary = () => screen.getByRole('navigation', { name: 'Primary' });

describe('routes', () => {
  it.each(Object.entries(ROUTE_HEADINGS))('renders %s', (path, heading) => {
    renderApp(path);
    expect(h1(heading)).toBeInTheDocument();
  });

  it('lands on Projects, and sends unknown paths there too', () => {
    const first = renderApp('/');
    expect(h1('Projects')).toBeInTheDocument();
    first.unmount();
    renderApp('/does-not-exist');
    expect(h1('Projects')).toBeInTheDocument();
  });

  it('lists Projects first and each supporting tool exactly once', () => {
    renderApp('/');
    expect(within(primary()).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/projects', '/analyzer', '/comparison', '/library', '/playground']);
    expect(within(primary()).getByText(en.shell.tools)).toBeInTheDocument();
  });

  it('navigates between pages by clicking sidebar links and marks the current one', () => {
    renderApp('/');
    for (const item of NAV_ITEMS) {
      const link = within(primary()).getByRole('link', { name: en.shell.nav[item.key] });
      fireEvent.click(link);
      expect(h1(ROUTE_HEADINGS[item.to] as RegExp)).toBeInTheDocument();
      expect(link).toHaveAttribute('aria-current', 'page');
    }
  });

  it('has no leftover early-build or phase wording', () => {
    for (const path of Object.keys(ROUTE_HEADINGS)) {
      const page = renderApp(path);
      expect(document.body.textContent).not.toMatch(/early build|Phase \d|\bAvailable\b/);
      page.unmount();
    }
  });
});

// The Projects page carries the product principles (formerly on the Home page).
describe('how it works', () => {
  it('describes budgets as request counts and separates measured, reported and estimated figures', () => {
    renderApp('/projects');
    const about = screen.getByText(en.projects.howHeading).closest('details') as HTMLElement;
    for (const claim of [/daily request budget/i, /not a spending limit/i, /measured latency/i, /provider-reported token counts/i, /estimated cost/i]) {
      expect(about).toHaveTextContent(claim);
    }
  });
});
