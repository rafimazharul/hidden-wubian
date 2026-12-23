import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * Reusable native <dialog> confirmation prompt shown before destructive actions
 * such as Blocking a user or Unfriending a friend.
 */
export function ActionConfirmDialog({
  open,
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busy = false,
  onCancel,
  onConfirm,
}) {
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
    if (e.target === dialogRef.current && !busy) {
      onCancel?.();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (!busy) onCancel?.();
      }}
      onClick={handleBackdropClick}
      aria-labelledby="action-confirm-title"
      className="hw-dialog m-auto w-[min(92vw,24rem)] p-0"
    >
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-danger)' }}
          >
            <AlertTriangle size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="action-confirm-title" className="text-base font-bold sm:text-lg">
              {title}
            </h2>
            {message && (
              <p className="mt-1 text-xs leading-relaxed sm:text-sm hw-text-muted">{message}</p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => onCancel?.()}
            className="min-h-10 cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold sm:text-sm disabled:opacity-50"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm?.()}
            className="min-h-10 cursor-pointer rounded-full px-4 py-2 text-xs font-bold text-white sm:text-sm disabled:opacity-55"
            style={{ backgroundColor: 'var(--hw-danger)' }}
          >
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
