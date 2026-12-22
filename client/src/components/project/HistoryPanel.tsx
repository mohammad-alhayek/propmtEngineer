import { useEffect, useState } from 'react';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { HistoryEntry, HistoryMeta, Project } from '@promptforge/shared';
import { api } from '../../api/client';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, PromptActions, fmt, h2, hint, type ApiError } from './shared';

export function HistoryPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const [items, setItems] = useState<HistoryMeta[] | null>(null);
  const [open, setOpen] = useState<HistoryEntry | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [confirm, setConfirm] = useState(false);

  async function load() {
    const r = await api.listHistory(project.id);
    if (r.ok) setItems(r.data);
    else setError(r.error);
  }
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  async function view(id: string) {
    const r = await api.getHistory(project.id, id);
    setConfirm(false);
    if (r.ok) setOpen(r.data);
    else setError(r.error);
  }
  async function remove(id: string) {
    const r = await api.deleteHistory(project.id, id);
    if (r.ok) {
      setOpen(null);
      setConfirm(false);
      await load();
      await onChanged();
    } else setError(r.error);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
      <Card aria-label="Prompt history">
        <h2 className={h2}>History ({items?.length ?? 0} / {PROJECT_LIMITS.historyEntries})</h2>
        <p className={hint}>Every successfully generated prompt is saved here automatically. When history is full, generation pauses until you delete entries; nothing is removed for you. History is separate from the Library and never becomes project memory.</p>
        {items?.length === 0 && <p className="mt-3 text-sm text-zinc-400">No generated prompts yet.</p>}
        <ul className="mt-3 space-y-2">
          {items?.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => void view(h.id)} className={`w-full rounded-lg border p-3 text-left text-sm ${open?.id === h.id ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'}`}>
                <span className="block truncate text-white">{h.task}</span>
                <span className="block text-xs text-zinc-400">{new Date(h.createdAt).toLocaleString()} · {fmt(h.promptChars)} characters · {h.model}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <div className="space-y-4">
        {error && <ErrorCard error={error} />}
        {open ? (
          <Card aria-label="History entry">
            <h2 className={h2}>Generated prompt</h2>
            <p className={hint}>Task: {open.task}</p>
            <pre data-testid="history-prompt" className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-zinc-100">{open.prompt}</pre>
            {open.notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-zinc-300">{open.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            <p className={hint}>Built with {open.context.memoryVersion === 0 ? 'no memory' : `memory v${open.context.memoryVersion}`} and {open.context.knowledge.length} knowledge file{open.context.knowledge.length === 1 ? '' : 's'} (≈ {fmt(open.context.estTokens)} tokens, approx.). A generated prompt is a proposal, not a record of completed work.</p>
            <PromptActions prompt={open.prompt} defaultTitle={open.task} />
            <div className="mt-3">
              {confirm ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void remove(open.id)}>Confirm delete from history</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
                </div>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>Delete from history…</Button>
              )}
            </div>
          </Card>
        ) : (
          <Card className="border-dashed"><p className="text-sm text-zinc-300">Select an entry to view it.</p></Card>
        )}
      </div>
    </div>
  );
}
