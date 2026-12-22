import { useEffect, useRef, useState } from 'react';
import { HardDrive, Settings, Trash2, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useSocket } from '../context/SocketContext.jsx';
import { getLocalHistorySummary, subscribeHistoryChanged } from '../storage/chatHistoryDb.js';

export function SettingsDialog({ open, onClose }) {
  const dialogRef = useRef(null);
  const { clearAllLocalChats, storageWarning } = useSocket();

  const [summary, setSummary] = useState({ strangerCount: 0, friendCount: 0, total: 0 });
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearedMsg, setClearedMsg] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setConfirmClear(false);
      setClearedMsg('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const refresh = async () => {
      const next = await getLocalHistorySummary();
      if (active) setSummary(next);
    };
    void refresh();
    const unsub = subscribeHistoryChanged(() => void refresh());
    return () => {
      active = false;
      unsub();
    };
  }, [open]);

  function handleBackdropClick(e) {
    if (e.target === dialogRef.current) {
      onClose();
    }
  }

  async function handleConfirmClearAll() {
    setClearing(true);
    try {
      await clearAllLocalChats();
      setConfirmClear(false);
      setClearedMsg('All saved chats on this device have been permanently cleared.');
      const next = await getLocalHistorySummary();
      setSummary(next);
    } finally {
      setClearing(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={handleBackdropClick}
      aria-labelledby="settings-dialog-title"
      className="hw-dialog m-auto w-[min(92vw,27rem)] p-0"
    >
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className="hw-surface-muted inline-flex h-9 w-9 items-center justify-center rounded-2xl"
              style={{ color: 'var(--hw-accent)' }}
            >
              <Settings size={18} aria-hidden="true" />
            </span>
            <h2 id="settings-dialog-title" className="text-base font-bold sm:text-lg">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full hw-surface-muted hw-text-muted hover:opacity-80"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* On-Device Chat History section */}
        <section className="hw-surface-muted space-y-3 rounded-2xl p-4 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-bold">
            <HardDrive size={16} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
            <span>On-Device Chat History</span>
          </div>

          <p className="leading-relaxed hw-text-muted">
            Chats are saved only on this device. Clearing browser data deletes them.
          </p>

          <ul className="list-disc space-y-1 pl-4 text-xs hw-text-muted">
            <li>
              <strong>Stranger chats:</strong> saved while active so refresh/reconnect restores
              them; read-only after ending and auto-deleted after 24 hours.
            </li>
            <li>
              <strong>Friend chats:</strong> saved on this device until deleted per friend, cleared
              here, or automatically deleted when unfriended/blocked.
            </li>
            <li>
              <strong>Audio:</strong> never recorded or stored.
            </li>
          </ul>

          {storageWarning && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border p-2.5 text-xs"
              style={{ borderColor: 'var(--hw-warm)', color: 'var(--hw-warm)' }}
            >
              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{storageWarning}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs" style={{ borderColor: 'var(--hw-border)' }}>
            <span className="hw-text-muted">
              Saved locally: <strong>{summary.strangerCount}</strong> stranger ·{' '}
              <strong>{summary.friendCount}</strong> friend
            </span>
          </div>

          {clearedMsg && (
            <div
              role="status"
              className="flex items-center gap-1.5 text-xs font-semibold"
              style={{ color: 'var(--hw-accent)' }}
            >
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>{clearedMsg}</span>
            </div>
          )}

          {!confirmClear ? (
            <button
              type="button"
              disabled={clearing || summary.total === 0}
              onClick={() => {
                setClearedMsg('');
                setConfirmClear(true);
              }}
              className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-xs font-bold disabled:opacity-45"
              style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
            >
              <Trash2 size={14} aria-hidden="true" />
              Clear all chats
            </button>
          ) : (
            <div
              className="space-y-2.5 rounded-2xl border p-3"
              style={{ borderColor: 'var(--hw-danger)' }}
            >
              <p className="text-xs font-semibold" style={{ color: 'var(--hw-danger)' }}>
                Clear all saved stranger and friend chats on this device? This cannot be undone.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => setConfirmClear(false)}
                  className="min-h-9 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => void handleConfirmClearAll()}
                  className="min-h-9 cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                  style={{ backgroundColor: 'var(--hw-danger)' }}
                >
                  {clearing ? 'Clearing...' : 'Yes, Clear All'}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </dialog>
  );
}
