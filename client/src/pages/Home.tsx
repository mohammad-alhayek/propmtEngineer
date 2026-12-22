import { Link } from 'react-router';
import { APP_NAME } from '@promptforge/shared';
import { NAV_ITEMS } from '../components/layout/nav';
import { Badge } from '../components/ui/Badge';
import { ButtonLink } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Icon } from '../components/ui/Icon';

// Design intentions, not current behaviour. Phrased with "will" or as design rules.
const PRINCIPLES = [
  ['Explicit AI calls only', 'Gemini is contacted only when you click a button that says so.'],
  [
    'Honest metrics',
    'Latency is measured by the backend and token counts come from the provider. Costs are labelled estimates, and anything unavailable shows N/A.',
  ],
  [
    'Frugal by default',
    'Output limits and a daily request budget keep usage small. The budget counts requests; it is not a spending limit.',
  ],
  ['Local first', 'Context previews, token estimates and project files stay on this machine. Project data is plain local files; nothing is deleted or evicted without you.'],
  ['You approve memory', 'Generated prompts and reports never change project memory by themselves. Every change is a version you can restore.'],
  ['Bring your own key', 'Your Gemini key is kept in backend memory and never saved to disk.'],
  ['Single user, local only', 'No accounts, no database, no cloud deployment.'],
] as const;

export default function Home() {
  return (
    <>
      <section className="mb-10">
        <p className="mb-3 text-sm font-medium text-accent-soft">Prompt engineering studio</p>
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          Build context-aware prompts with{' '}
          <span className="bg-gradient-to-r from-violet-300 to-accent bg-clip-text text-transparent">
            {APP_NAME}
          </span>
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-zinc-300">
          Keep each project's mandatory instructions, Markdown knowledge and approved memory in one place, describe your task, and Gemini writes a prompt that uses them. Memory changes only when you approve them. The Analyzer still scores and optimizes any raw prompt without running it. Each request reports measured latency, provider-reported token counts, and estimated cost, under a daily request budget (a count of requests, not a spending limit).
        </p>
        <div
          role="note"
          className="mt-5 flex max-w-2xl flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-panel-2/60 px-4 py-3 text-sm text-zinc-300"
        >
          <Badge tone="accent">Early build</Badge>
          <span>
            Projects, the Analyzer, the Playground and API Settings work. Comparison and Library are not built yet.
            Gemini is contacted only when you press a button that says so (Generate, Summarize, Analyze, Run or Test connection).
          </span>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink to="/projects">Open projects</ButtonLink>
          <ButtonLink to="/analyzer" variant="secondary">
            Analyze a prompt
          </ButtonLink>
          <ButtonLink to="/playground" variant="secondary">
            Go to Playground
          </ButtonLink>
        </div>
      </section>

      <section aria-labelledby="explore" className="mb-10">
        <h2 id="explore" className="mb-4 text-sm font-semibold uppercase tracking-wide text-zinc-400">
          Explore
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {NAV_ITEMS.filter((i) => i.to !== '/').map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group rounded-xl border border-line bg-panel/80 p-5 transition-colors hover:border-accent/50 hover:bg-panel-2"
            >
              <span className="mb-3 flex items-start justify-between gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent-soft">
                  <Icon name={item.icon} />
                </span>
                {item.available ? <Badge tone="good">Available</Badge> : <Badge>Planned · Phase {item.phase}</Badge>}
              </span>
              <span className="block font-medium text-white">{item.label}</span>
              <span className="mt-1 block text-sm text-zinc-400">{item.summary}</span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="principles">
        <h2
          id="principles"
          className="mb-1 text-sm font-semibold uppercase tracking-wide text-zinc-400"
        >
          Design principles
        </h2>
        <p className="mb-4 text-sm text-zinc-400">
          How PromptForge is designed to work as the features land.
        </p>
        <Card>
          <dl className="grid gap-5 sm:grid-cols-2">
            {PRINCIPLES.map(([term, desc]) => (
              <div key={term}>
                <dt className="font-medium text-white">{term}</dt>
                <dd className="mt-1 text-sm text-zinc-400">{desc}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </section>
    </>
  );
}
