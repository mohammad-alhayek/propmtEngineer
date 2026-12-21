import { Badge } from './ui/Badge';
import { Card } from './ui/Card';
import { Icon, type IconName } from './ui/Icon';
import { PageHeader } from './ui/PageHeader';

// Placeholder body for pages whose features land in later phases.
export function PlannedPage({
  title,
  description,
  phase,
  icon,
  features,
}: {
  title: string;
  description: string;
  phase: number;
  icon: IconName;
  features: string[];
}) {
  return (
    <>
      <PageHeader
        title={title}
        description={description}
        badge={<Badge tone="accent">Planned · Phase {phase}</Badge>}
      />
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="flex min-h-56 flex-col items-center justify-center gap-3 border-dashed text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10 text-accent-soft">
            <Icon name={icon} className="h-6 w-6" />
          </span>
          <p className="font-medium text-white">Not built yet · Phase {phase}</p>
          <p className="max-w-sm text-sm text-zinc-300">
            The layout and navigation are in place. This page has no working features yet, and
            nothing here contacts Gemini.
          </p>
        </Card>
        <Card>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
            Planned features
          </h2>
          <ul className="space-y-2 text-sm text-zinc-300">
            {features.map((f) => (
              <li key={f} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                {f}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
