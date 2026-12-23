import { useCallback, useRef, useState } from 'react';
import { Outlet } from 'react-router';
import { APP_NAME } from '@promptforge/shared';
import { useEscapeKey, useFocusTrap, useScrollLock } from '../../hooks/useDialogBehavior';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useI18n } from '../../i18n';
import { ApiSettingsModal } from '../ApiSettingsModal';
import { Icon } from '../ui/Icon';
import { Sidebar } from './Sidebar';

export function AppShell() {
  const { t } = useI18n();
  // Matches Tailwind's `lg` breakpoint. Assume desktop when matchMedia is unavailable.
  const isDesktop = useMediaQuery('(min-width: 1024px)', true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const asideRef = useRef<HTMLElement>(null);

  // Leaving drawer mode (resizing to desktop) resets the drawer so it does not reopen later.
  if (isDesktop && menuOpen) setMenuOpen(false);

  const drawerOpen = menuOpen && !isDesktop;
  const drawerHidden = !isDesktop && !menuOpen;

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const openSettings = useCallback(() => {
    setMenuOpen(false);
    setSettingsOpen(true);
  }, []);

  useEscapeKey(drawerOpen, closeMenu);
  useScrollLock(drawerOpen);
  useFocusTrap(asideRef, drawerOpen);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
      {/* Mobile top bar */}
      <div
        inert={drawerOpen}
        className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-canvas/95 px-4 py-3 backdrop-blur lg:hidden"
      >
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={t.shell.openNavigation}
          aria-expanded={drawerOpen}
          aria-controls="app-sidebar"
          className="rounded-md p-1.5 text-muted hover:bg-hover"
        >
          <Icon name="menu" />
        </button>
        <span className="font-semibold text-strong">{APP_NAME}</span>
      </div>

      {/* Mobile drawer backdrop */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={closeMenu}
          aria-hidden="true"
        />
      )}

      {/* Sidebar: always visible on desktop; a modal drawer on mobile. When the drawer is
          closed it is inert and aria-hidden so it cannot be focused or announced. */}
      <aside
        ref={asideRef}
        id="app-sidebar"
        aria-label={t.shell.navigationMenu}
        role={drawerOpen ? 'dialog' : undefined}
        aria-modal={drawerOpen || undefined}
        inert={drawerHidden}
        aria-hidden={drawerHidden || undefined}
        tabIndex={-1}
        className={`fixed inset-y-0 start-0 z-50 w-64 border-e border-line bg-panel outline-none transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-auto lg:translate-x-0 lg:rtl:translate-x-0 ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'
        }`}
      >
        <Sidebar onNavigate={closeMenu} onOpenSettings={openSettings} />
      </aside>

      <main inert={drawerOpen} className="min-w-0 px-4 py-8 sm:px-8 lg:px-10 lg:py-10">
        <div className="mx-auto max-w-5xl">
          <Outlet />
        </div>
      </main>

      <ApiSettingsModal open={settingsOpen} onClose={closeSettings} />
    </div>
  );
}
