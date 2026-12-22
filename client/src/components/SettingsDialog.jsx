import { useEffect, useRef, useState } from 'react';
import { HardDrive, Settings, Trash2, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useSocket } from '../context/SocketContext.jsx';
import {
  getFriendSavePreference,
  getLocalHistorySummary,
  makeFriendChatKey,
  subscribeHistoryChanged,
} from '../storage/chatHistoryDb.js';

/**
 * Per-Friend Chat Settings dialog — opened ONLY from the Settings (⚙️) icon
 * beside a friend's name on the Friends page or inside an active friend chat.
 */
export function SettingsDialog({ open, friend, onClose }) {
  const dialogRef = useRef(null);
  const {
    setFriendSaveOptIn,
    deleteLocalChat,
    clearAllLocalChats,
    storageWarning,
  } = useSocket();

  const [saveEnabled, setSaveEnabled] = useState(false);
  const [summary, setSummary] = useState({ friendCount: 0, total: 0 });
  const [confirmDeleteOne, setConfirmDeleteOne] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const friendshipId = friend?.friendshipId || null;
  const friendLabel = friend?.label || 'Friend';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setConfirmDeleteOne(false);
      setConfirmClearAll(false);
      setStatusMsg('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open || !friendshipId) return undefined;
    let active = true;
    const refresh = async () => {
      const [pref, nextSummary] = await Promise.all([
        getFriendSavePreference(friendshipId),
        getLocalHistorySummary(),
      ]);
      if (!active) return;
      setSaveEnabled(pref === true);
      setSummary(nextSummary);
    };
    void refresh();
    const unsub = subscribeHistoryChanged(() => void refresh());
    return () => {
      active = false;
      unsub();
    };
  }, [open, friendshipId]);

  function handleBackdropClick(e) {
    if (e.target === dialogRef.current) {
      onClose();
    }
  }

  async function handleToggleSave(nextChecked) {
    if (!friendshipId || busy) return;
    setBusy(true);
    setStatusMsg('');
    try {
      await setFriendSaveOptIn(friendshipId, nextChecked, friendLabel);
      setSaveEnabled(nextChecked);
      setStatusMsg(
        nextChecked
          ? `Chat saving turned ON for ${friendLabel} on this device.`
          : `Chat saving turned OFF for ${friendLabel}. New messages will not be saved.`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteFriendChat() {
    if (!friendshipId || busy) return;
    setBusy(true);
    try {
      await deleteLocalChat(makeFriendChatKey(friendshipId));
      // Keep preference as OFF after explicit delete so it doesn't silently re-save without consent
      await setFriendSaveOptIn(friendshipId, false, friendLabel);
      setSaveEnabled(false);
      setConfirmDeleteOne(false);
      setStatusMsg(`Deleted saved chat with ${friendLabel} from this device.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmClearAll() {
    setBusy(true);
    try {
      await clearAllLocalChats();
      setSaveEnabled(false);
      setConfirmClearAll(false);
      setStatusMsg('All saved friend chats on this device have been cleared.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={handleBackdropClick}
      aria-labelledby="friend-settings-dialog-title"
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
            <div>
              <h2 id="friend-settings-dialog-title" className="text-base font-bold sm:text-lg">
                {friendLabel} · Settings
              </h2>
              <p className="text-[11px] hw-text-muted">On-device friend chat history</p>
            </div>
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

        <section className="hw-surface-muted space-y-3.5 rounded-2xl p-4 text-xs sm:text-sm">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-semibold">
              <HardDrive size={16} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
              <span>Save chat on this device</span>
            </span>
            <input
              type="checkbox"
              checked={saveEnabled}
              disabled={busy}
              onChange={(e) => void handleToggleSave(e.target.checked)}
              className="h-5 w-5 cursor-pointer"
            />
          </label>

          <p className="text-xs leading-relaxed hw-text-muted">
            Chats are saved only on this device. Clearing browser data deletes them. Stranger chats
            and voice audio are never saved.
          </p>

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

          {statusMsg && (
            <div
              role="status"
              className="flex items-center gap-1.5 text-xs font-semibold"
              style={{ color: 'var(--hw-accent)' }}
            >
              <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
              <span>{statusMsg}</span>
            </div>
          )}

          <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--hw-border)' }}>
            {/* Per-friend Delete chat */}
            {!confirmDeleteOne ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmClearAll(false);
                  setConfirmDeleteOne(true);
                }}
                className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold disabled:opacity-45"
                style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-warm)' }}
              >
                <Trash2 size={14} aria-hidden="true" />
                Delete chat with {friendLabel}
              </button>
            ) : (
              <div
                className="space-y-2 rounded-2xl border p-3"
                style={{ borderColor: 'var(--hw-warm)' }}
              >
                <p className="text-xs font-semibold" style={{ color: 'var(--hw-warm)' }}>
                  Delete saved messages with {friendLabel} on this device?
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteOne(false)}
                    className="min-h-8 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold"
                    style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteFriendChat()}
                    className="min-h-8 cursor-pointer rounded-full px-3.5 py-1 text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--hw-danger)' }}
                  >
                    Delete Chat
                  </button>
                </div>
              </div>
            )}

            {/* Clear all saved friend chats */}
            {!confirmClearAll ? (
              <button
                type="button"
                disabled={busy || summary.total === 0}
                onClick={() => {
                  setConfirmDeleteOne(false);
                  setConfirmClearAll(true);
                }}
                className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-xs font-bold disabled:opacity-45"
                style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
              >
                <Trash2 size={14} aria-hidden="true" />
                Clear all chats
              </button>
            ) : (
              <div
                className="space-y-2 rounded-2xl border p-3"
                style={{ borderColor: 'var(--hw-danger)' }}
              >
                <p className="text-xs font-semibold" style={{ color: 'var(--hw-danger)' }}>
                  Clear all saved friend chats on this device? This cannot be undone.
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClearAll(false)}
                    className="min-h-8 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold"
                    style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmClearAll()}
                    className="min-h-8 cursor-pointer rounded-full px-3.5 py-1 text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--hw-danger)' }}
                  >
                    Yes, Clear All
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </dialog>
  );
}
