import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from './helpers';

describe('Home copy', () => {
  it('describes budgets as request counts, not spending', () => {
    renderApp('/');
    expect(screen.getAllByText(/daily request budget/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/not a spending limit/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/firm cap on what you spend/i)).not.toBeInTheDocument();
  });

  it('separates measured latency, provider-reported tokens, and estimated cost', () => {
    renderApp('/');
    expect(screen.getAllByText(/measured latency/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/provider-reported token counts/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/estimated cost/i).length).toBeGreaterThan(0);
  });

  it('states that this is an early build that cannot run prompts', () => {
    renderApp('/');
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(/early build/i);
    expect(note).toHaveTextContent(/cannot be run yet/i);
  });

  it('marks every feature card as planned with its phase', () => {
    renderApp('/');
    expect(screen.getAllByText(/Planned · Phase \d/)).toHaveLength(4);
  });
});

describe('placeholders are explicit', () => {
  it('labels the sidebar API status as unavailable, not as a real state', () => {
    renderApp('/');
    expect(screen.getByText('Not available yet')).toBeInTheDocument();
    expect(screen.getByText(/arrive in Phase 3/)).toBeInTheDocument();
  });

  it('labels the API Settings dialog as a placeholder with no key input', () => {
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: /API Settings/ }));
    const dialog = screen.getByRole('dialog', { name: 'API Settings' });
    expect(dialog).toHaveTextContent('Placeholder');
    expect(dialog).toHaveTextContent(/No key can be entered yet/);
    expect(dialog.querySelector('input')).toBeNull();
  });

  it.each(['/builder', '/playground', '/comparison', '/library'])(
    'marks %s as not built yet',
    (path) => {
      renderApp(path);
      expect(screen.getByText(/Planned · Phase \d/)).toBeInTheDocument();
      expect(screen.getByText(/Not built yet/)).toBeInTheDocument();
      expect(screen.getByText(/no working features yet/i)).toBeInTheDocument();
    },
  );
});
