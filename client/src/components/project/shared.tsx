import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n, type Msg } from '../../i18n';
import { SaveToLibrary } from '../SaveToLibrary';
import { COUNTED, errorText, type ShownError } from '../../lib/errors';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

export { field, h2, hint, label } from '../ui/styles';
export const fmt = (n: number) => n.toLocaleString('en-US');

export type ApiError = ShownError;

/** `resend` names the button that would send a new request. */
export function ErrorCard({ error, resend }: { error: ApiError; resend?: string }) {
  const { t } = useI18n();
  return (
    <Card role="alert" className="border-danger/40">
      <Badge tone="bad">{t.errors.title[error.code] ?? t.common.error}</Badge>
      <p className="mt-2 text-sm text-danger">{errorText(t, error)}</p>
      {COUNTED.includes(error.code) && <p className="mt-2 text-xs text-muted">{resend ? t.common.countedResend(resend) : t.common.countedNote}</p>}
      {error.code === 'NO_KEY' && <p className="mt-2 text-xs text-muted">{t.common.openSettingsHint}</p>}
    </Card>
  );
}

// Actions on a prompt text: copy, hand over to the Playground or Analyzer (nothing runs), and an
// explicit, separate "Save to Library" (the global Library is not the project's history).
export function PromptActions({ prompt, defaultTitle }: { prompt: string; defaultTitle: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [note, setNote] = useState<{ text: Msg } | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setNote({ text: (m) => m.common.copied });
    } catch {
      setNote({ text: (m) => m.common.copyFailed });
    }
  }
  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => void copy()}>{t.promptActions.copy}</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate('/playground', { state: { userPrompt: prompt } })}>{t.promptActions.playground}</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate('/analyzer', { state: { prompt } })}>{t.promptActions.analyzer}</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate('/comparison', { state: { a: prompt } })}>{t.promptActions.compare}</Button>
      </div>
      <SaveToLibrary text={prompt} defaultTitle={defaultTitle} source="project" />
      {note && <p role="status" className="text-sm text-muted">{note.text(t)}</p>}
    </div>
  );
}
