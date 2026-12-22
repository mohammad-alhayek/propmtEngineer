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
import { PageHeader } from '../components/ui/PageHeader';

const TABS = [
  ['generate', 'Generate'],
  ['instructions', 'Instructions'],
  ['knowledge', 'Knowledge'],
  ['memory', 'Memory'],
  ['history', 'History'],
  ['settings', 'Settings'],
] as const;
type Tab = (typeof TABS)[number][0];

export default function ProjectDetail() {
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
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);

  if (error && !project) {
    return (
      <>
        <PageHeader title="Project" description="This project could not be opened." />
        <ErrorCard error={error} />
        <p className="mt-4 text-sm"><Link to="/projects" className="underline">Back to projects</Link></p>
      </>
    );
  }
  if (!project) return <p className="text-sm text-zinc-300">Loading project…</p>;

  return (
    <>
      <PageHeader
        title={project.name}
        description="Generate prompts from this project's instructions, knowledge and approved memory. Gemini is contacted only when you press Generate or Summarize."
        badge={<Badge tone="accent">{project.memoryVersion === 0 ? 'No memory' : `Memory v${project.memoryVersion}`}</Badge>}
      />
      <p className="-mt-5 mb-5 text-sm"><Link to="/projects" className="text-zinc-400 underline">All projects</Link></p>
      <div role="tablist" aria-label="Project sections" className="mb-5 flex flex-wrap gap-2">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            type="button"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="project-panel"
            onClick={() => setTab(id)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${tab === id ? 'border-accent bg-accent/10 text-white' : 'border-line bg-panel-2 text-zinc-300 hover:border-accent/50'}`}
          >
            {label}
          </button>
        ))}
      </div>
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
