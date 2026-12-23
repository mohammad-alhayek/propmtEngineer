import { useState } from 'react';
import { useI18n, type Msg } from '../i18n';
import { localize } from '../lib/errors';
import { saveGeneratedPrompt, type LibrarySource } from '../storage/savedPrompts';
import { Button } from './ui/Button';
import { field } from './ui/styles';

// Explicit, separate action: copies the prompt text into the global Library (browser storage).
export function SaveToLibrary({ text, defaultTitle, source, idSuffix = '' }: { text: string; defaultTitle: string; source: LibrarySource; idSuffix?: string }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(defaultTitle.slice(0, 120));
  const [note, setNote] = useState<{ text: Msg } | null>(null);
  function save() {
    const r = saveGeneratedPrompt(title, text, source);
    setNote({ text: r.ok ? (m) => m.promptActions.savedToLibrary : (m) => localize(m, r.message, m.errors.code.INTERNAL) });
  }
  const id = `lib-title${idSuffix}`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label className="mb-1 block text-xs text-muted" htmlFor={id}>{t.promptActions.libraryTitle}</label>
          <input id={id} dir="auto" className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </div>
        <Button size="sm" variant="secondary" onClick={save}>{t.promptActions.saveToLibrary}</Button>
      </div>
      {note && <p role="status" className="text-sm text-muted">{note.text(t)}</p>}
    </div>
  );
}
