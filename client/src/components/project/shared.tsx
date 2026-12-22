import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ClientErrorCode } from '../../api/client';
import { saveGeneratedPrompt } from '../../storage/savedPrompts';
import { COUNTED, ERROR_TITLE } from '../../lib/errors';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

export const field =
  'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
export const h2 = 'mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400';
export const hint = 'mt-1 text-xs leading-relaxed text-zinc-400';
export const fmt = (n: number) => n.toLocaleString('en-US');

export type ApiError = { code: ClientErrorCode; message: string };

export function ErrorCard({ error }: { error: ApiError }) {
  return (
    <Card role="alert" className="border-red-400/30">
      <Badge tone="bad">{ERROR_TITLE[error.code] ?? 'Error'}</Badge>
      <p className="mt-2 text-sm text-red-200">{error.message}</p>
      {COUNTED.includes(error.code) && <p className="mt-2 text-xs text-zinc-300">This request was counted against your budget. It is not retried automatically.</p>}
      {error.code === 'NO_KEY' && <p className="mt-2 text-xs text-zinc-300">Open “API Settings” in the sidebar to add a key.</p>}
    </Card>
  );
}

// Actions on a prompt text: copy, hand over to the Playground or Analyzer (nothing runs), and an
// explicit, separate "Save to Library" (the global Library is not the project's history).
export function PromptActions({ prompt, defaultTitle }: { prompt: string; defaultTitle: string }) {
  const navigate = useNavigate();
  const [note, setNote] = useState<string | null>(null);
  const [title, setTitle] = useState(defaultTitle.slice(0, 120));
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setNote('Copied to the clipboard.');
    } catch {
      setNote('Copy failed. Select the text and copy it manually.');
    }
  }
  function save() {
    const r = saveGeneratedPrompt(title, prompt);
    setNote(r.ok ? 'Saved to the Library (browser storage). The project history is unchanged.' : r.message);
  }
  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => void copy()}>Copy prompt</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate('/playground', { state: { userPrompt: prompt } })}>Open in Playground (does not run)</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate('/analyzer', { state: { prompt } })}>Open in Analyzer (does not run)</Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label className="mb-1 block text-xs text-zinc-300" htmlFor="lib-title">Library title</label>
          <input id="lib-title" className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </div>
        <Button size="sm" variant="secondary" onClick={save}>Save to Library</Button>
      </div>
      {note && <p role="status" className="text-sm text-zinc-300">{note}</p>}
    </div>
  );
}
