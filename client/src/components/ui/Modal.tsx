import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { useEscapeKey, useFocusTrap, useScrollLock } from '../../hooks/useDialogBehavior';
import { Icon } from './Icon';

export function Modal({
  open,
  title,
  onClose,
  children,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Make everything behind the dialog inert (unfocusable, hidden from assistive tech).
  // Declared before the focus trap so its cleanup runs first and the trigger can regain focus.
  useEffect(() => {
    if (!open) return;
    const changed: Element[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el === overlayRef.current || el.hasAttribute('inert')) continue;
      if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      el.setAttribute('inert', '');
      changed.push(el);
    }
    return () => changed.forEach((el) => el.removeAttribute('inert'));
  }, [open]);

  useFocusTrap(panelRef, open);
  useScrollLock(open);
  useEscapeKey(open, onClose);

  if (!open) return null;

  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative max-h-[90vh] w-full ${wide ? "max-w-xl" : "max-w-md"} overflow-y-auto rounded-xl border border-line bg-panel p-5 shadow-2xl outline-none sm:p-6`}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-lg font-semibold text-strong">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="rounded-md p-1 text-subtle hover:bg-hover hover:text-strong"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
