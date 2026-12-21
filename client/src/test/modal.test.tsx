import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Modal } from '../components/ui/Modal';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open dialog</button>
      <button>Background button</button>
      <Modal open={open} title="Test dialog" onClose={() => setOpen(false)}>
        <button>Inner action</button>
      </Modal>
    </>
  );
}

function openDialog() {
  const trigger = screen.getByRole('button', { name: 'Open dialog' });
  trigger.focus(); // jsdom does not focus on click
  fireEvent.click(trigger);
  return trigger;
}

describe('Modal accessibility', () => {
  it('moves focus into the dialog and marks it modal', () => {
    render(<Harness />);
    openDialog();
    const dialog = screen.getByRole('dialog', { name: 'Test dialog' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('traps Tab and Shift+Tab inside the dialog', () => {
    render(<Harness />);
    openDialog();
    const closeX = screen.getByRole('button', { name: 'Close' });
    const inner = screen.getByRole('button', { name: 'Inner action' });

    inner.focus();
    fireEvent.keyDown(inner, { key: 'Tab' });
    expect(closeX).toHaveFocus();

    fireEvent.keyDown(closeX, { key: 'Tab', shiftKey: true });
    expect(inner).toHaveFocus();
  });

  it('pulls focus back in if it escapes the dialog', () => {
    render(<Harness />);
    openDialog();
    (document.body as HTMLElement).focus();
    fireEvent.keyDown(document.body, { key: 'Tab' });
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('makes background content inert and locks scrolling while open, then restores both', () => {
    const { container } = render(<Harness />);
    openDialog();
    expect(container).toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(container).not.toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('');
  });

  it('closes on Escape and restores focus to the trigger', () => {
    render(<Harness />);
    const trigger = openDialog();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes via the close button and restores focus to the trigger', () => {
    render(<Harness />);
    const trigger = openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
