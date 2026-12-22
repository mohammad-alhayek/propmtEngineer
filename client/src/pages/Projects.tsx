import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { Project } from '@promptforge/shared';
import { api } from '../api/client';
import { ErrorCard, field, hint, type ApiError } from '../components/project/shared';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';

export default function Projects() {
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
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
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
      <PageHeader
        title="Projects"
        description="A project holds your mandatory instructions, knowledge files and approved memory. PromptForge turns them and your current task into a context-aware prompt. Everything is stored as local files on this machine."
        badge={<Badge tone="good">Available</Badge>}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <form noValidate onSubmit={onCreate} aria-label="New project">
          <Card>
            <label htmlFor="pj-name" className="mb-1 block text-sm font-medium text-zinc-200">New project name</label>
            <input id="pj-name" className={field} value={name} maxLength={PROJECT_LIMITS.nameChars} onChange={(e) => setName(e.target.value)} disabled={busy} placeholder="e.g. Billing service" />
            <p className={hint}>Up to {PROJECT_LIMITS.projects} projects. Creating a project never contacts Gemini.</p>
            <div className="mt-3"><Button type="submit" disabled={busy || name.trim() === ''}>Create project</Button></div>
          </Card>
          {error && <div className="mt-4"><ErrorCard error={error} /></div>}
        </form>
        <div className="space-y-3" aria-live="polite">
          {projects === null && !error && <Card><p className="text-sm text-zinc-300">Loading projects…</p></Card>}
          {projects?.length === 0 && <Card className="border-dashed"><p className="text-sm text-zinc-300">No projects yet. Create one, then add instructions and knowledge.</p></Card>}
          {projects?.map((p) => (
            <Link key={p.id} to={`/projects/${p.id}`} className="block rounded-xl border border-line bg-panel/80 p-5 transition-colors hover:border-accent/50 hover:bg-panel-2">
              <span className="block font-medium text-white">{p.name}</span>
              <span className="mt-2 flex flex-wrap gap-2">
                <Badge tone={p.instructionsSet ? 'good' : 'warn'}>{p.instructionsSet ? 'Instructions set' : 'Instructions missing'}</Badge>
                <Badge>{p.knowledgeCount} knowledge file{p.knowledgeCount === 1 ? '' : 's'}</Badge>
                <Badge>{p.memoryVersion === 0 ? 'No memory' : `Memory v${p.memoryVersion}`}</Badge>
                <Badge>{p.historyCount} in history</Badge>
              </span>
            </Link>
          ))}
          {corrupt.length > 0 && (
            <Card role="alert" className="border-amber-400/30">
              <Badge tone="warn">Unreadable project data</Badge>
              <p className="mt-2 text-sm text-amber-200">{corrupt.length} project folder{corrupt.length === 1 ? ' is' : 's are'} unreadable and not shown. Nothing was changed or deleted; the files stay on disk under server/data/projects.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
