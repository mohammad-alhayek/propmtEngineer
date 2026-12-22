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

  it('states what works', () => {
    renderApp('/');
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(/early build/i);
    expect(note).toHaveTextContent(/Projects, the Analyzer, the Playground, Comparison, the Library and API Settings work/);
  });

  it('marks every page available; none is a placeholder any more', () => {
    renderApp('/');
    expect(screen.queryAllByText(/Planned · Phase \d/)).toHaveLength(0);
    expect(screen.getAllByText('Available')).toHaveLength(5);
  });
});

