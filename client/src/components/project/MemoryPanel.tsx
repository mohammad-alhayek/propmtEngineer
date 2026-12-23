import { useEffect, useRef, useState } from 'react';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { MemoryProposal, MemoryState, MemoryVersionMeta, Project, SummarizeMemoryResult } from '@promptforge/shared';
import { useI18n, type Msg } from '../../i18n';
import { api } from '../../api/client';
import { useApi } from '../../context/ApiContext';
import { diffLines } from '../../lib/diff';
import { MetricsPanel } from '../MetricsPanel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, field, fmt, h2, hint, label, type ApiError } from './shared';

export function MemoryPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const { t, formatDate } = useI18n();
  const x = t.memory;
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
  const [note, setNote] = useState<{ text: Msg } | null>(null);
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
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const version = mem?.version ?? versions[0]?.version ?? 0;
  const model = models?.models.find((m) => m.id === (modelId ?? models.models.find((x) => x.recommended)?.id ?? models.models[0]?.id));
  const remaining = usage?.remaining.generation ?? 0;
  const blockReason = !models
    ? t.common.loadingModels
    : ctx.keyConfigured !== true
      ? t.common.setKeyFirst
      : usage?.state !== 'ok'
        ? t.common.usageBlocked
        : remaining <= 0
          ? t.common.budgetUsedUp
          : report.trim() === ''
            ? x.needReport
            : report.length > PROJECT_LIMITS.reportChars
              ? x.reportTooLong(fmt(PROJECT_LIMITS.reportChars))
              : mem === null
                ? x.unreadableMemory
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
      const v = r.data.version;
      setNote({ text: (m) => m.memory.approved(v) });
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
      const v = r.data.version;
      setNote({ text: (m) => m.memory.savedAs(v) });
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
      const v = r.data.version;
      setNote({ text: (m) => m.memory.restored(n, v) });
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
            <h2 className="text-base font-semibold text-strong">{x.confirmed}</h2>
            <Badge tone="accent">{version === 0 ? x.noneYet : x.version(version)}</Badge>
          </div>
          <p className={hint}>{x.holds}</p>
          <label htmlFor="mem-edit" className={`${label} mt-3`}>{x.editor}</label>
          <textarea id="mem-edit" dir="auto" rows={10} className={field} value={edit} onChange={(e) => setEdit(e.target.value)} disabled={busy || mem === null} />
          <p className={hint}>{x.editorHint(fmt(edit.length), fmt(PROJECT_LIMITS.memoryChars))}</p>
          <div className="mt-3"><Button disabled={busy || mem === null || edit.trim() === '' || edit === (mem?.current?.content ?? '')} onClick={() => void saveManual()}>{x.saveVersion}</Button></div>
        </Card>

        <Card>
          <h2 className={h2}>{x.fromReport}</h2>
          <label htmlFor="mem-report" className={label}>{x.report}</label>
          <textarea id="mem-report" dir="auto" rows={6} className={field} value={report} onChange={(e) => setReport(e.target.value)} disabled={running} placeholder={x.reportPlaceholder} />
          <p className={hint}>{x.reportHint(fmt(report.length), fmt(PROJECT_LIMITS.reportChars))}</p>
          <label htmlFor="mem-model" className={`${label} mt-3`}>{t.common.model}</label>
          <select id="mem-model" value={model?.id ?? ''} disabled={running || !models} onChange={(e) => setModelId(e.target.value)} className={field}>
            {models?.models.map((m) => (<option key={m.id} value={m.id}>{m.label}{m.recommended ? ` ${t.common.recommended}` : ''}</option>))}
          </select>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button disabled={running || blockReason !== null} onClick={() => void onSummarize()}>{running ? x.summarizing : x.summarize}</Button>
            <span className="text-sm text-subtle">{usage ? t.common.leftToday(remaining) : ''}</span>
          </div>
          {blockReason && !running && <p className={hint}>{blockReason}</p>}
        </Card>

        {proposal && (
          <Card aria-label={x.proposal}>
            <h2 className={h2}>{x.proposalHeading}</h2>
            <ul dir="auto" className="mb-3 list-disc space-y-1 ps-5 text-sm text-fg">{proposal.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
            <div aria-label={x.changes} className="max-h-64 overflow-auto rounded-lg border border-line bg-canvas p-2 font-mono text-xs">
              {diff.map((l, i) => (
                <div key={i} dir="auto" className={l.kind === 'add' ? 'bg-success/10 text-success' : l.kind === 'del' ? 'bg-danger/10 text-danger' : 'text-subtle'}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>
              ))}
            </div>
            <label htmlFor="mem-proposed" className={`${label} mt-3`}>{x.editBefore}</label>
            <textarea id="mem-proposed" dir="auto" rows={8} className={field} value={proposed} onChange={(e) => setProposed(e.target.value)} disabled={busy} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button disabled={busy || proposed.trim() === ''} onClick={() => void approve()}>{x.approve}</Button>
              <Button variant="secondary" disabled={busy} onClick={() => setProposal(null)}>{x.reject}</Button>
            </div>
          </Card>
        )}
        {last?.outcome === 'blocked' && <Card role="alert" className="border-danger/40"><Badge tone="bad">{t.common.blocked}</Badge><p className="mt-2 text-sm text-danger">{x.blocked}</p></Card>}
        {last && <MetricsPanel metrics={last.metrics} title={x.usageTitle} />}
        {note && <p role="status" className="text-sm text-success">{note.text(t)}</p>}
        {error && (
          <div className="space-y-2">
            <ErrorCard error={error} />
            {stale && <Button variant="secondary" onClick={() => { setProposal(null); setError(null); void load(); }}>{x.reload}</Button>}
          </div>
        )}
      </div>

      <Card aria-label={x.versionsAria}>
        <h2 className={h2}>{x.versions(PROJECT_LIMITS.memoryVersions)}</h2>
        <p className={hint}>{x.versionsHint}</p>
        {unreadable.length > 0 && <p role="alert" className="mt-2 text-sm text-warning">{x.unreadable(unreadable.join(', '), unreadable.length)}</p>}
        {versions.length === 0 && <p className="mt-3 text-sm text-subtle">{x.noVersions}</p>}
        <ul className="mt-3 space-y-2">
          {versions.map((v) => (
            <li key={v.version} className="rounded-lg border border-line p-3 text-sm">
              <span className="font-medium text-strong">{x.version(v.version)}</span> <span className="text-subtle">· {x.source[v.source]}{v.restoredFrom ? x.restoredOf(v.restoredFrom) : ''} · {t.generate.chars(fmt(v.chars))}</span>
              <span className="block text-xs text-subtle">{formatDate(v.createdAt)}</span>
              {v.version !== version && <div className="mt-2"><Button size="sm" variant="secondary" disabled={busy} onClick={() => void restore(v.version)} aria-label={x.restoreAria(v.version)}>{x.restore}</Button></div>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
