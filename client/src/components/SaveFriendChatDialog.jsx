import { useEffect, useRef } from 'react';
import { HardDrive, Check, X } from 'lucide-react';

/**
 * Opt-in popup shown when two users become friends (or start a friend chat for the first time),
 * asking whether to save their chats locally on this device.
 */
export function SaveFriendChatDialog({ open, friendLabel, onChoose }) {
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
      onChoose(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onChoose(false);
      }}
      onClick={handleBackdropClick}
      aria-labelledby="save-friend-chat-title"
      className="hw-dialog m-auto w-[min(92vw,25rem)] p-0"
    >
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-accent)' }}
          >
            <HardDrive size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="save-friend-chat-title" className="text-base font-bold sm:text-lg">
              Save Chat with {friendLabel || 'this Friend'}?
            </h2>
            <p className="mt-1 text-xs leading-relaxed sm:text-sm hw-text-muted">
              Do you want to save your chat messages with{' '}
              <strong>{friendLabel || 'this friend'}</strong> on this device?
            </p>
            <p className="mt-2 text-[11px] leading-relaxed hw-text-muted">
              Chats are saved only on this device. Clearing browser data deletes them. Audio is
              never saved, and you can change this anytime from the settings icon next to their
              name.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => onChoose(false)}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-full border px-4 py-2 text-xs font-semibold sm:text-sm"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            <X size={14} aria-hidden="true" />
            Don&apos;t Save
          </button>
          <button
            type="button"
            onClick={() => onChoose(true)}
            className="hw-btn-primary inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold sm:text-sm"
          >
            <Check size={14} aria-hidden="true" />
            Save on Device
          </button>
        </div>
      </div>
    </dialog>
  );
}
