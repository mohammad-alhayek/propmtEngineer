import { useState } from 'react';
import { saveGeneratedPrompt, type LibrarySource } from '../storage/savedPrompts';
import { Button } from './ui/Button';

const field = 'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400';

// Explicit, separate action: copies the prompt text into the global Library (browser storage).
export function SaveToLibrary({ text, defaultTitle, source, idSuffix = '' }: { text: string; defaultTitle: string; source: LibrarySource; idSuffix?: string }) {
  const [title, setTitle] = useState(defaultTitle.slice(0, 120));
  const [note, setNote] = useState<string | null>(null);
  function save() {
    const r = saveGeneratedPrompt(title, text, source);
    setNote(r.ok ? 'Saved to the Library (browser storage). Nothing else was changed.' : r.message);
  }
  const id = `lib-title${idSuffix}`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label className="mb-1 block text-xs text-zinc-300" htmlFor={id}>Library title</label>
          <input id={id} className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </div>
        <Button size="sm" variant="secondary" onClick={save}>Save to Library</Button>
      </div>
      {note && <p role="status" className="text-sm text-zinc-300">{note}</p>}
    </div>
  );
}
