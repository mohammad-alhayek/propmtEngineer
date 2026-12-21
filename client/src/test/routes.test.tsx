import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '../components/layout/nav';
import { renderApp, ROUTE_HEADINGS } from './helpers';

describe('routes', () => {
  it.each(Object.entries(ROUTE_HEADINGS))('renders %s', (path, heading) => {
    renderApp(path);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  it('lists all five pages in the sidebar', () => {
    renderApp('/');
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getAllByRole('link')).toHaveLength(5);
  });

  it('navigates between pages by clicking sidebar links and marks the current one', () => {
    renderApp('/');
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    for (const item of NAV_ITEMS) {
      const link = within(nav).getByRole('link', { name: item.label });
      fireEvent.click(link);
      expect(
        screen.getByRole('heading', { level: 1, name: ROUTE_HEADINGS[item.to] }),
      ).toBeInTheDocument();
      expect(link).toHaveAttribute('aria-current', 'page');
    }
  });

  it('redirects unknown paths to Home', () => {
    renderApp('/does-not-exist');
    expect(screen.getByRole('heading', { level: 1, name: ROUTE_HEADINGS['/'] })).toBeInTheDocument();
  });
});
