import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Project } from '@promptforge/shared';
import { api } from '../api/client';
import { GeneratePanel } from '../components/project/GeneratePanel';
import { HistoryPanel } from '../components/project/HistoryPanel';
import { InstructionsPanel } from '../components/project/InstructionsPanel';
import { KnowledgePanel } from '../components/project/KnowledgePanel';
import { MemoryPanel } from '../components/project/MemoryPanel';
import { SettingsPanel } from '../components/project/SettingsPanel';
import { ErrorCard, type ApiError } from '../components/project/shared';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { useI18n } from '../i18n';

const TABS = ['generate', 'instructions', 'knowledge', 'memory', 'history', 'settings'] as const;
type Tab = (typeof TABS)[number];

export default function ProjectDetail() {
  const { t } = useI18n();
  const x = t.project;
  const { projectId = '' } = useParams();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [tab, setTab] = useState<Tab>('generate');

  const reload = useCallback(async () => {
    const r = await api.getProject(projectId); // local read only
    if (r.ok) {
      setProject(r.data);
      setError(null);
    } else setError(r.error);
  }, [projectId]);
  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0);
    return () => clearTimeout(timer);
  }, [reload]);

  if (error && !project) {
    return (
      <>
        <PageHeader title={x.fallbackTitle} description={x.cannotOpen} />
        <ErrorCard error={error} />
        <p className="mt-4 text-sm"><Link to="/projects" className="underline">{x.back}</Link></p>
      </>
    );
  }
  if (!project) return <p className="text-sm text-muted">{x.loading}</p>;

  return (
    <>
      <p className="mb-3 text-sm"><Link to="/projects" className="text-subtle underline hover:text-fg">{x.all}</Link></p>
      <PageHeader
        title={<bdi>{project.name}</bdi>}
        description={x.description}
        badge={<Badge tone="accent">{project.memoryVersion === 0 ? t.projects.noMemory : t.projects.memoryVersion(project.memoryVersion)}</Badge>}
      />
      <div role="tablist" aria-label={x.sections} className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((id) => (
          <button
            key={id}
            role="tab"
            type="button"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="project-panel"
            onClick={() => setTab(id)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === id ? 'border-accent text-strong' : 'border-transparent text-subtle hover:text-fg'}`}
          >
            {x.tabs[id]}
          </button>
        ))}
      </div>
      {!project.instructionsSet && tab !== 'instructions' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3">
          <p className="text-sm text-warning">{x.needInstructions}</p>
          <Button size="sm" variant="secondary" onClick={() => setTab('instructions')}>{x.setInstructions}</Button>
        </div>
      )}
      <div role="tabpanel" id="project-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'generate' && <GeneratePanel project={project} />}
        {tab === 'instructions' && <InstructionsPanel project={project} onChanged={reload} />}
        {tab === 'knowledge' && <KnowledgePanel project={project} onChanged={reload} />}
        {tab === 'memory' && <MemoryPanel project={project} onChanged={reload} />}
        {tab === 'history' && <HistoryPanel project={project} onChanged={reload} />}
        {tab === 'settings' && <SettingsPanel project={project} onChanged={reload} />}
      </div>
    </>
  );
}
