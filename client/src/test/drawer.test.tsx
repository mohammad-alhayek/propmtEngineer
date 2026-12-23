import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { mockViewport, renderApp, resetViewport } from './helpers';

const sidebar = () => document.getElementById('app-sidebar') as HTMLElement;
const menuButton = () => screen.getByRole('button', { name: 'Open navigation' });

function openDrawer() {
  const button = menuButton();
  button.focus(); // jsdom does not focus on click
  fireEvent.click(button);
  return button;
}

afterEach(() => {
  resetViewport();
  document.body.style.overflow = '';
});

describe('mobile drawer', () => {
  it('is hidden from the keyboard and assistive tech while closed', () => {
    mockViewport(false);
    renderApp('/');
    expect(sidebar()).toHaveAttribute('inert');
    expect(sidebar()).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens as a modal drawer, focuses its first link, and inert-s the page behind', () => {
    mockViewport(false);
    renderApp('/');
    openDrawer();

    expect(sidebar()).not.toHaveAttribute('inert');
    expect(sidebar()).toHaveAttribute('role', 'dialog');
    expect(sidebar()).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveFocus();
    expect(screen.getByRole('main')).toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('hidden');
    expect(menuButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps Tab inside the drawer', () => {
    mockViewport(false);
    renderApp('/');
    openDrawer();
    const settings = screen.getByRole('button', { name: /API Settings/ });
    settings.focus();
    fireEvent.keyDown(settings, { key: 'Tab' });
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveFocus();
  });

  it('closes on Escape, restores focus to the menu button, and unlocks scrolling', () => {
    mockViewport(false);
    renderApp('/');
    const button = openDrawer();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(sidebar()).toHaveAttribute('inert');
    expect(button).toHaveFocus();
    expect(screen.getByRole('main')).not.toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('');
  });

  it('closes when a navigation link is chosen', () => {
    mockViewport(false);
    renderApp('/');
    openDrawer();
    fireEvent.click(screen.getByRole('link', { name: 'Playground' }));
    expect(sidebar()).toHaveAttribute('inert');
    expect(screen.getByRole('heading', { level: 1, name: 'Playground' })).toBeInTheDocument();
  });

  it('closes the drawer when opening API Settings, and returns focus to the menu button afterwards', () => {
    mockViewport(false);
    renderApp('/');
    const button = openDrawer();
    fireEvent.click(screen.getByRole('button', { name: /API Settings/ }));

    expect(screen.getByRole('dialog', { name: 'API Settings' })).toBeInTheDocument();
    expect(sidebar()).toHaveAttribute('inert');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('desktop sidebar', () => {
  it('stays visible, focusable and non-modal', () => {
    mockViewport(true);
    renderApp('/');
    expect(sidebar()).not.toHaveAttribute('inert');
    expect(sidebar()).not.toHaveAttribute('aria-hidden');
    expect(sidebar()).not.toHaveAttribute('role', 'dialog');
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('returns focus to the API Settings button after the dialog closes', () => {
    mockViewport(true);
    renderApp('/');
    const settings = screen.getByRole('button', { name: /API Settings/ });
    settings.focus();
    fireEvent.click(settings);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(settings).toHaveFocus();
  });
});
