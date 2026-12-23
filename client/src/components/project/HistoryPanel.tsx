import { useEffect, useState } from 'react';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { HistoryEntry, HistoryMeta, Project } from '@promptforge/shared';
import { useI18n } from '../../i18n';
import { api } from '../../api/client';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorCard, PromptActions, fmt, h2, hint, type ApiError } from './shared';

export function HistoryPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const { t, formatDate } = useI18n();
  const x = t.history;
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
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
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
      <Card aria-label={x.aria}>
        <h2 className={h2}>{x.heading(items?.length ?? 0, PROJECT_LIMITS.historyEntries)}</h2>
        <p className={hint}>{x.explain}</p>
        {items?.length === 0 && <p className="mt-3 text-sm text-subtle">{x.empty}</p>}
        <ul className="mt-3 space-y-2">
          {items?.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => void view(h.id)} className={`w-full rounded-lg border p-3 text-start text-sm ${open?.id === h.id ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'}`}>
                <span dir="auto" className="block truncate text-strong">{h.task}</span>
                <span className="block text-xs text-subtle">{x.meta(formatDate(h.createdAt), fmt(h.promptChars), h.model)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <div className="space-y-4">
        {error && <ErrorCard error={error} />}
        {open ? (
          <Card aria-label={x.entry}>
            <h2 className={h2}>{t.generate.result}</h2>
            <p dir="auto" className={hint}>{x.task(open.task)}</p>
            <pre data-testid="history-prompt" dir="auto" className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 text-sm text-fg">{open.prompt}</pre>
            {open.notes.length > 0 && <ul dir="auto" className="mt-2 list-disc ps-5 text-sm text-muted">{open.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            <p className={hint}>{x.builtWith(open.context.memoryVersion, open.context.knowledge.length, fmt(open.context.estTokens))}</p>
            <PromptActions prompt={open.prompt} defaultTitle={open.task} />
            <div className="mt-3">
              {confirm ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void remove(open.id)}>{x.confirmDelete}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>{t.common.keep}</Button>
                </div>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>{x.delete}</Button>
              )}
            </div>
          </Card>
        ) : (
          <Card className="border-dashed"><p className="text-sm text-muted">{x.select}</p></Card>
        )}
      </div>
    </div>
  );
}
