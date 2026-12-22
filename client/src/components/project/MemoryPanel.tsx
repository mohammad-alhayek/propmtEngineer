import { useEffect, useRef, useState } from 'react';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { MemoryProposal, MemoryState, MemoryVersionMeta, Project, SummarizeMemoryResult } from '@promptforge/shared';
import { api } from '../../api/client';
import { useApi } from '../../context/ApiContext';
import { diffLines } from '../../lib/diff';
import { MetricsPanel } from '../MetricsPanel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, h2, hint, type ApiError } from './shared';

export function MemoryPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const ctx = useApi();
  const { models, usage } = ctx;
  const [mem, setMem] = useState<MemoryState | null>(null);
  const [versions, setVersions] = useState<MemoryVersionMeta[]>([]);
  const [unreadable, setUnreadable] = useState<number[]>([]);
  const [edit, setEdit] = useState('');
  const [report, setReport] = useState('');
  const [modelId, setModelId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [proposal, setProposal] = useState<MemoryProposal | null>(null);
  const [proposed, setProposed] = useState('');
  const [last, setLast] = useState<SummarizeMemoryResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function load() {
    const [m, v] = await Promise.all([api.getMemory(project.id), api.listMemoryVersions(project.id)]); // local reads
    if (m.ok) {
      setMem(m.data);
      setEdit(m.data.current?.content ?? '');
    } else setError(m.error);
    if (v.ok) {
      setVersions(v.data.versions);
      setUnreadable(v.data.unreadable);
    }
  }
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const version = mem?.version ?? versions[0]?.version ?? 0;
  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const blockReason = !models
    ? 'Loading models…'
    : ctx.keyConfigured !== true
      ? 'Set an API key in API Settings first.'
      : usage?.state !== 'ok'
        ? 'Usage tracking is blocked or unreliable. Open API Settings to resolve it.'
        : remaining <= 0
          ? 'The daily generation budget is used up.'
          : report.trim() === ''
            ? 'Paste an implementation report.'
            : report.length > PROJECT_LIMITS.reportChars
              ? `The report is over ${fmt(PROJECT_LIMITS.reportChars)} characters.`
              : mem === null
                ? 'Memory could not be read.'
                : null;

  async function onSummarize() {
    if (inFlight.current || running || blockReason || !model) return;
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setNote(null);
    setProposal(null);
    const r = await ctx.summarizeMemory(project.id, { requestId: crypto.randomUUID(), model: model.id, report, baseVersion: version });
    inFlight.current = false;
    setRunning(false);
    if (!r.ok) return setError(r.error);
    setLast(r.data);
    if (r.data.proposal) {
      setProposal(r.data.proposal);
      setProposed(r.data.proposal.proposedContent);
    }
  }

  async function approve() {
    if (!proposal || busy) return;
    setBusy(true);
    const r = await api.applyMemory(project.id, { baseVersion: proposal.baseVersion, content: proposed, source: 'report', note: 'From implementation report' });
    setBusy(false);
    if (r.ok) {
      setProposal(null);
      setReport('');
      setError(null);
      setNote(`Approved: saved as memory version ${r.data.version}.`);
      await load();
      await onChanged();
    } else setError(r.error);
  }

  async function saveManual() {
    if (busy) return;
    setBusy(true);
    const r = await api.applyMemory(project.id, { baseVersion: version, content: edit, source: 'manual' });
    setBusy(false);
    if (r.ok) {
      setError(null);
      setNote(`Saved as memory version ${r.data.version}.`);
      await load();
      await onChanged();
    } else setError(r.error);
  }

  async function restore(n: number) {
    if (busy) return;
    setBusy(true);
    const r = await api.restoreMemory(project.id, n, version);
    setBusy(false);
    if (r.ok) {
      setError(null);
      setNote(`Restored version ${n} as new version ${r.data.version}. History is unchanged.`);
      await load();
      await onChanged();
    } else setError(r.error);
  }

  const diff = proposal ? diffLines(mem?.current?.content ?? '', proposed) : [];
  const stale = error?.code === 'CONFLICT';

  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-4">
        <Card>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">Confirmed memory</h2>
            <Badge tone="accent">{version === 0 ? 'None yet' : `Version ${version}`}</Badge>
          </div>
          <p className={hint}>Holds only what you have confirmed. Generated prompts and unreviewed reports never become memory on their own, and generating a prompt does not mean work was done.</p>
          <label htmlFor="mem-edit" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Memory (Markdown)</label>
          <textarea id="mem-edit" rows={10} className={field} value={edit} onChange={(e) => setEdit(e.target.value)} disabled={busy || mem === null} />
          <p className={hint}>{fmt(edit.length)} / {fmt(PROJECT_LIMITS.memoryChars)} characters. Never store keys or secrets.</p>
          <div className="mt-3"><Button disabled={busy || mem === null || edit.trim() === '' || edit === (mem?.current?.content ?? '')} onClick={() => void saveManual()}>Save as new version</Button></div>
        </Card>

        <Card>
          <h2 className={h2}>Update from an implementation report</h2>
          <label htmlFor="mem-report" className="mb-1 block text-sm font-medium text-zinc-200">Implementation report</label>
          <textarea id="mem-report" rows={6} className={field} value={report} onChange={(e) => setReport(e.target.value)} disabled={running} placeholder="Paste what was actually done, as you know it." />
          <p className={hint}>{fmt(report.length)} / {fmt(PROJECT_LIMITS.reportChars)} characters. The report is unverified: it is sent as data, not stored, and nothing changes until you approve a proposal.</p>
          <label htmlFor="mem-model" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Model</label>
          <select id="mem-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)} className={field}>
            {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ' (recommended)' : ''}</option>))}
          </select>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button disabled={running || blockReason !== null} onClick={() => void onSummarize()}>{running ? 'Summarizing…' : 'Summarize (1 generation request)'}</Button>
            <span className="text-sm text-zinc-400">{usage ? `${remaining} left today` : ''}</span>
          </div>
          {blockReason && !running && <p className={hint}>{blockReason}</p>}
        </Card>

        {proposal && (
          <Card aria-label="Proposed memory change">
            <h2 className={h2}>Proposed memory change (not saved yet)</h2>
            <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-zinc-200">{proposal.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
            <div aria-label="Changes" className="max-h-64 overflow-auto rounded-lg border border-line bg-canvas p-2 font-mono text-xs">
              {diff.map((l, i) => (
                <div key={i} className={l.kind === 'add' ? 'bg-emerald-400/10 text-emerald-200' : l.kind === 'del' ? 'bg-red-400/10 text-red-200' : 'text-zinc-400'}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>
              ))}
            </div>
            <label htmlFor="mem-proposed" className="mb-1 mt-3 block text-sm font-medium text-zinc-200">Edit before approving</label>
            <textarea id="mem-proposed" rows={8} className={field} value={proposed} onChange={(e) => setProposed(e.target.value)} disabled={busy} />
            <div className="mt-3 flex gap-2">
              <Button disabled={busy || proposed.trim() === ''} onClick={() => void approve()}>Approve and save as new version</Button>
              <Button variant="secondary" disabled={busy} onClick={() => setProposal(null)}>Reject</Button>
            </div>
          </Card>
        )}
        {last?.outcome === 'blocked' && <Card role="alert" className="border-red-400/30"><Badge tone="bad">Blocked</Badge><p className="mt-2 text-sm text-red-200">No proposal was produced; the provider blocked the request. It was counted against your budget and memory is unchanged.</p></Card>}
        {last && <MetricsPanel metrics={last.metrics} title="Summarization request usage" />}
        {note && <p role="status" className="text-sm text-emerald-300">{note}</p>}
        {error && (
          <div className="space-y-2">
            <ErrorCard error={error} />
            {stale && <Button variant="secondary" onClick={() => { setProposal(null); setError(null); void load(); }}>Reload latest memory and review again</Button>}
          </div>
        )}
      </div>

      <Card aria-label="Memory versions">
        <h2 className={h2}>Versions (latest {PROJECT_LIMITS.memoryVersions} kept)</h2>
        <p className={hint}>Restoring copies an old version into a new one; nothing is rewritten. When a 51st version is saved, the oldest one is removed.</p>
        {unreadable.length > 0 && <p role="alert" className="mt-2 text-sm text-amber-300">Version{unreadable.length === 1 ? '' : 's'} {unreadable.join(', ')} could not be read and {unreadable.length === 1 ? 'was' : 'were'} left untouched. Restore an earlier version to recover.</p>}
        {versions.length === 0 && <p className="mt-3 text-sm text-zinc-400">No versions yet.</p>}
        <ul className="mt-3 space-y-2">
          {versions.map((v) => (
            <li key={v.version} className="rounded-lg border border-line p-3 text-sm">
              <span className="font-medium text-white">Version {v.version}</span> <span className="text-zinc-400">· {v.source}{v.restoredFrom ? ` of v${v.restoredFrom}` : ''} · {fmt(v.chars)} chars</span>
              <span className="block text-xs text-zinc-400">{new Date(v.createdAt).toLocaleString()}</span>
              {v.version !== version && <div className="mt-2"><Button size="sm" variant="secondary" disabled={busy} onClick={() => void restore(v.version)} aria-label={`Restore version ${v.version}`}>Restore as new version</Button></div>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
