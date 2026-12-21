import { NavLink } from 'react-router';
import { APP_NAME } from '@promptforge/shared';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { NAV_ITEMS } from './nav';

export function Sidebar({
  onNavigate,
  onOpenSettings,
}: {
  onNavigate: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <div className="flex items-center gap-2.5 px-2 pt-1">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-strong text-white shadow-md shadow-accent/30">
          <Icon name="bolt" className="h-4.5 w-4.5" />
        </span>
        <span className="text-lg font-semibold tracking-tight text-white">{APP_NAME}</span>
      </div>

      <nav aria-label="Primary" className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-accent/15 text-white ring-1 ring-inset ring-accent/30'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  name={item.icon}
                  className={`h-5 w-5 ${isActive ? 'text-accent-soft' : 'text-zinc-400 group-hover:text-zinc-200'}`}
                />
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto rounded-xl border border-line bg-panel-2/60 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-zinc-400">
            Gemini API
          </span>
          {/* Static placeholder, not a real status. Replaced by live status in Phase 3. */}
          <Badge>Not available yet</Badge>
        </div>
        <p className="mb-3 text-xs leading-relaxed text-zinc-400">
          Key entry and connection status arrive in Phase 3.
        </p>
        <Button variant="secondary" size="sm" className="w-full" onClick={onOpenSettings}>
          <Icon name="key" className="h-4 w-4" />
          API Settings
        </Button>
      </div>
    </div>
  );
}
