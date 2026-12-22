import { screen } from '@testing-library/react';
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

  it('states what works and what does not yet', () => {
    renderApp('/');
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(/early build/i);
    expect(note).toHaveTextContent(/Projects, the Analyzer, the Playground and API Settings work/);
    expect(note).toHaveTextContent(/not built yet/i);
  });

  it('marks Projects, the Analyzer and the Playground available and the other cards as planned with their phase', () => {
    renderApp('/');
    expect(screen.getAllByText(/Planned · Phase \d/)).toHaveLength(2);
    expect(screen.getAllByText('Available')).toHaveLength(3);
  });
});

describe('placeholders are explicit', () => {
  it.each(['/comparison', '/library'])(
    'marks %s as not built yet',
    (path) => {
      renderApp(path);
      expect(screen.getByText(/Planned · Phase \d/)).toBeInTheDocument();
      expect(screen.getByText(/Not built yet/)).toBeInTheDocument();
      expect(screen.getByText(/no working features yet/i)).toBeInTheDocument();
    },
  );
});
