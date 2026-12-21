import { useEffect, useRef } from 'react';
import { ShieldBan, Info } from 'lucide-react';

export function BlockConfirmDialog({ open, onClose }) {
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

  function handleDialogClose() {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    onClose?.();
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={handleDialogClose}
      aria-labelledby="block-confirm-title"
      className="hw-dialog"
    >
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <ShieldBan size={20} style={{ color: 'var(--hw-danger)' }} aria-hidden="true" />
          <h1 id="block-confirm-title" className="text-lg font-bold">
            User Blocked
          </h1>
        </div>

        <p className="text-sm leading-relaxed">
          The conversation has ended, any friendship between you two has been removed, and you will
          not be matched with this person again.
        </p>

        <div className="hw-surface-muted flex items-start gap-2.5 rounded-xl p-3.5 text-xs leading-relaxed hw-text-muted">
          <Info size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--hw-warm)' }} aria-hidden="true" />
          <p>
            <strong>Privacy trade-off:</strong> Blocks are linked to your anonymous browser cookie.
            Clearing browser data, using private/incognito mode, or switching to a new device
            creates a new identity—old friendships and blocks do <strong>not</strong> carry over, so
            a previously blocked person could be matched again.
          </p>
        </div>

        <button
          type="button"
          autoFocus
          onClick={() => dialogRef.current?.close()}
          className="hw-btn-primary w-full min-h-11 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-bold"
        >
          Got it
        </button>
      </div>
    </dialog>
  );
}
