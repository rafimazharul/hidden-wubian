import { useEffect, useRef } from 'react';
import { Users, Square } from 'lucide-react';

export function OnlyTwoUsersDialog({ open, onClose, onEndChat }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function handleBackdropClick(e) {
    if (e.target === dialogRef.current) {
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={handleBackdropClick}
      aria-labelledby="only-two-users-title"
      className="hw-dialog m-auto w-[min(92vw,25rem)] p-0"
    >
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-warm)' }}
          >
            <Users size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="only-two-users-title" className="text-base font-bold sm:text-lg">
              Only 2 Users Online
            </h2>
            <p className="mt-1 text-xs leading-relaxed sm:text-sm hw-text-muted">
              There are only <strong>2 users</strong> online on Hidden WUBian right now, so there
              is nobody else to match with. You can keep chatting or end this chat.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold sm:text-sm"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            Keep Chatting
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onEndChat();
            }}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold sm:text-sm"
            style={{
              backgroundColor: 'var(--hw-danger)',
              color: '#ffffff',
            }}
          >
            <Square size={12} aria-hidden="true" />
            End Chat
          </button>
        </div>
      </div>
    </dialog>
  );
}
