import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { Project } from '@promptforge/shared';
import { api } from '../api/client';
import { ErrorCard, field, h2, hint, label, type ApiError } from '../components/project/shared';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { useI18n } from '../i18n';

function ProjectCard({ project: p }: { project: Project }) {
  const { t, formatDate } = useI18n();
  const x = t.projects;
  return (
    <Link to={`/projects/${p.id}`} className="group flex h-full flex-col rounded-xl border border-line bg-panel p-5 shadow-sm transition-colors hover:border-accent">
      <span className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent-soft">
          <Icon name="builder" />
        </span>
        <span className="min-w-0">
          <span dir="auto" className="block break-words text-base font-semibold text-strong">{p.name}</span>
          <span className="block text-xs text-subtle">{x.updated(formatDate(p.updatedAt))}</span>
        </span>
      </span>
      <span className="mt-4 flex flex-wrap gap-2">
        <Badge tone={p.instructionsSet ? 'good' : 'warn'}>{p.instructionsSet ? x.instructionsSet : x.instructionsMissing}</Badge>
        <Badge>{x.knowledgeCount(p.knowledgeCount)}</Badge>
        <Badge>{p.memoryVersion === 0 ? x.noMemory : x.memoryVersion(p.memoryVersion)}</Badge>
        <Badge>{x.historyCount(p.historyCount)}</Badge>
      </span>
      <span className="mt-4 text-sm font-medium text-accent-soft group-hover:underline">{p.instructionsSet ? x.nextGenerate : x.nextInstructions}</span>
    </Link>
  );
}

export default function Projects() {
  const { t } = useI18n();
  const x = t.projects;
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [corrupt, setCorrupt] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function load() {
    const r = await api.listProjects(); // local read only
    if (r.ok) {
      setProjects(r.data.projects);
      setCorrupt(r.data.corruptIds);
    } else setError(r.error);
  }
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (busy || name.trim() === '') return;
    setBusy(true);
    setError(null);
    const r = await api.createProject(name.trim());
    setBusy(false);
    if (r.ok) {
      setName('');
      await load();
    } else setError(r.error);
  }

  return (
    <>
      <PageHeader title={x.title} description={x.description} />

      <form noValidate onSubmit={onCreate} aria-label={x.newForm}>
        <Card>
          <label htmlFor="pj-name" className={label}>{x.newName}</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="pj-name" dir="auto" className={field} value={name} maxLength={PROJECT_LIMITS.nameChars} onChange={(e) => setName(e.target.value)} disabled={busy} placeholder={x.namePlaceholder} />
            <Button type="submit" className="shrink-0" disabled={busy || name.trim() === ''}>{x.create}</Button>
          </div>
          <p className={hint}>{x.nameHint(PROJECT_LIMITS.projects)}</p>
        </Card>
      </form>
      {error && <div className="mt-4"><ErrorCard error={error} /></div>}

      <section className="mt-8" aria-labelledby="pj-list">
        <h2 id="pj-list" className={h2}>{x.listHeading}</h2>
        <div aria-live="polite">
          {projects === null && !error && <Card><p className="text-sm text-muted">{x.loading}</p></Card>}
          {projects?.length === 0 && (
            <Card className="border-dashed py-8 text-center">
              <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10 text-accent-soft">
                <Icon name="builder" className="h-6 w-6" />
              </span>
              <p className="font-medium text-strong">{x.emptyTitle}</p>
              <ol className="mx-auto mt-4 max-w-md list-inside list-decimal space-y-1.5 text-start text-sm text-muted">
                {x.steps.map((s) => <li key={s}>{s}</li>)}
              </ol>
            </Card>
          )}
          <ul className="grid gap-4 md:grid-cols-2">
            {projects?.map((p) => (
              <li key={p.id}><ProjectCard project={p} /></li>
            ))}
          </ul>
          {corrupt.length > 0 && (
            <Card role="alert" className="mt-4 border-warning/40">
              <Badge tone="warn">{x.corruptBadge}</Badge>
              <p className="mt-2 text-sm text-warning">{x.corrupt(corrupt.length)}</p>
            </Card>
          )}
        </div>
      </section>

      <details className="mt-10 rounded-xl border border-line bg-panel p-5">
        <summary className="cursor-pointer text-sm font-semibold text-strong">{x.howHeading}</summary>
        <dl className="mt-4 grid gap-5 sm:grid-cols-2">
          {x.principles.map(([term, desc]) => (
            <div key={term}>
              <dt className="font-medium text-strong">{term}</dt>
              <dd className="mt-1 text-sm text-subtle">{desc}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}
