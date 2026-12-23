import { NavLink } from 'react-router';
import { APP_NAME } from '@promptforge/shared';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { useApi } from '../../context/ApiContext';
import { useI18n, type Lang, type ThemePref } from '../../i18n';
import { NAV_ITEMS, type NavItem } from './nav';

const select = 'w-full rounded-lg border border-field bg-field-bg px-2 py-1.5 text-sm text-fg hover:border-accent/70';

function NavEntry({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const { t } = useI18n();
  return (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      className={({ isActive }) =>
        `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
          isActive ? 'bg-accent/15 text-strong ring-1 ring-inset ring-accent/40' : 'text-subtle hover:bg-hover hover:text-fg'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon name={item.icon} className={`h-5 w-5 ${isActive ? 'text-accent-soft' : 'text-subtle group-hover:text-fg'}`} />
          {t.shell.nav[item.key]}
        </>
      )}
    </NavLink>
  );
}

export function Sidebar({
  onNavigate,
  onOpenSettings,
}: {
  onNavigate: () => void;
  onOpenSettings: () => void;
}) {
  const { keyConfigured, serverReachable, lastTest, usage } = useApi();
  const { t, lang, setLang, theme, setTheme } = useI18n();
  const s = t.shell.status;
  const [primary, ...tools] = NAV_ITEMS as [NavItem, ...NavItem[]];
  const status =
    serverReachable === false
      ? (<Badge tone="bad">{s.unreachable}</Badge>)
      : usage && usage.state !== 'ok'
        ? (<Badge tone="bad">{s.usageBlocked}</Badge>)
        : keyConfigured === null
          ? (<Badge>{t.common.checking}</Badge>)
          : !keyConfigured
            ? (<Badge>{s.noKey}</Badge>)
            : lastTest?.ok
              ? (<Badge tone="good">{s.connected}</Badge>)
              : lastTest
                ? (<Badge tone="warn">{s.testFailed}</Badge>)
                : (<Badge tone="warn">{s.notVerified}</Badge>);
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-4">
      <div className="flex items-center gap-2.5 px-2 pt-1">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-strong text-white">
          <Icon name="bolt" className="h-4.5 w-4.5" />
        </span>
        <span className="text-lg font-semibold tracking-tight text-strong">{APP_NAME}</span>
      </div>

      <nav aria-label={t.shell.primaryNav} className="flex flex-col gap-1">
        <NavEntry item={primary} onNavigate={onNavigate} />
        <p className="mb-1 mt-4 px-3 text-xs font-medium text-subtle">{t.shell.tools}</p>
        {tools.map((item) => (
          <NavEntry key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </nav>

      <div className="mt-auto grid grid-cols-2 gap-2">
        <label className="text-xs text-subtle">
          {t.shell.language}
          <select className={`${select} mt-1`} value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            {/* Each language names itself, so it can be found whatever is currently shown. */}
            <option value="en" lang="en">English</option>
            <option value="ar" lang="ar">العربية</option>
          </select>
        </label>
        <label className="text-xs text-subtle">
          {t.shell.theme}
          <select className={`${select} mt-1`} value={theme} onChange={(e) => setTheme(e.target.value as ThemePref)}>
            {(['system', 'light', 'dark'] as const).map((v) => (
              <option key={v} value={v}>{t.shell.themes[v]}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-subtle">{t.shell.geminiApi}</span>
          {status}
        </div>
        <p className="mb-3 text-xs leading-relaxed text-subtle">{t.shell.keyStays}</p>
        <Button variant="secondary" size="sm" className="w-full" onClick={onOpenSettings}>
          <Icon name="key" className="h-4 w-4" />
          {t.shell.apiSettings}
        </Button>
      </div>
    </div>
  );
}
