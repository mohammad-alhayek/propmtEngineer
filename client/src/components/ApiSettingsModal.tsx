import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';

// Placeholder (Phase 1). Replaced in Phase 3 by key entry, a connection test, and budgets.
export function ApiSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="API Settings" onClose={onClose}>
      <div className="mb-3">
        <Badge tone="accent">Placeholder</Badge>
      </div>
      <p className="text-sm leading-relaxed text-zinc-300">
        No key can be entered yet, and nothing is stored or sent. Key entry, an explicit connection
        test, and budget settings arrive in Phase 3.
      </p>
      <p className="mt-3 text-sm leading-relaxed text-zinc-400">
        Once built, your Gemini key will be held in backend memory only and never saved to disk.
      </p>
      <div className="mt-6 flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
}
