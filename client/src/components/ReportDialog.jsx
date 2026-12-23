import { useEffect, useRef, useState } from 'react';
import { Flag, X, AlertCircle, CheckCircle2 } from 'lucide-react';

const REASONS = [
  { value: 'harassment', label: 'Harassment or abusive language' },
  { value: 'sexual_content', label: 'Unwanted sexual content' },
  { value: 'spam', label: 'Spam or scam links' },
  { value: 'threat', label: 'Threats or violence' },
  { value: 'other', label: 'Other rule violation' },
];

export function ReportDialog({ open, onClose, onReported }) {
  const dialogRef = useRef(null);
  const [reason, setReason] = useState('harassment');
  const [note, setNote] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setReason('harassment');
      setNote('');
      setAlsoBlock(true);
      setConfirming(false);
      setError('');
      setResult(null);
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

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setSubmitting(true);

    try {
      const res = await fetch('/api/safety/report', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, note: note.trim(), alsoBlock }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Could not submit report.');
        return;
      }
      setResult(data);
      onReported?.(data);
    } catch {
      setError('Network error while submitting report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={handleDialogClose}
      aria-labelledby="report-dialog-title"
      className="hw-dialog"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Flag size={18} style={{ color: 'var(--hw-danger)' }} aria-hidden="true" />
            <h1 id="report-dialog-title" className="text-lg font-bold">
              Report Conversation
            </h1>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close report dialog"
            className="cursor-pointer rounded-lg p-1.5 hw-text-muted hover:opacity-80"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {result ? (
          <div className="mt-4 space-y-4">
            <div className="hw-surface-muted flex items-start gap-2.5 rounded-xl p-4 text-sm">
              <CheckCircle2
                size={20}
                className="mt-0.5 shrink-0"
                style={{ color: 'var(--hw-accent)' }}
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-semibold">Report submitted for safety review.</p>
                <p className="text-xs hw-text-muted">
                  Saved {result.evidenceCount} recent message(s) as evidence. Evidence is
                  automatically deleted after 30 days.
                </p>
                {result.blocked && (
                  <p className="text-xs hw-text-muted">
                    This user has also been blocked on your current browser identity. Note: clearing
                    browser data, private mode, or switching devices creates a new identity and old
                    blocks do not carry over.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="hw-btn-primary w-full min-h-11 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-bold"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <p className="hw-surface-muted rounded-xl p-3 text-xs leading-relaxed hw-text-muted">
              Only the <strong>last 20 messages</strong> of this chat are saved as moderation
              evidence and are <strong>automatically deleted after 30 days</strong>.
            </p>

            <fieldset className="space-y-2 border-0 p-0 m-0">
              <legend className="mb-2 text-sm font-semibold">Select a reason</legend>
              {REASONS.map((item) => (
                <label
                  key={item.value}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm"
                  style={{ borderColor: 'var(--hw-border)' }}
                >
                  <input
                    type="radio"
                    name="reason"
                    value={item.value}
                    checked={reason === item.value}
                    onChange={() => setReason(item.value)}
                    className="h-4 w-4 shrink-0 cursor-pointer"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </fieldset>

            <div className="space-y-1">
              <label htmlFor="report-note" className="block text-sm font-semibold">
                Optional note
              </label>
              <textarea
                id="report-note"
                name="note"
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add any extra context (optional)..."
                className="hw-input w-full rounded-xl border px-3 py-2 text-sm"
              />
              <div className="text-right text-[11px] hw-text-muted">{note.length}/500</div>
            </div>

            <div className="flex items-start gap-2.5">
              <input
                id="report-also-block"
                type="checkbox"
                checked={alsoBlock}
                onChange={(e) => setAlsoBlock(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer"
              />
              <label htmlFor="report-also-block" className="cursor-pointer text-sm leading-snug">
                Also block this user immediately (ends chat and removes any friendship)
              </label>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border p-3 text-xs sm:text-sm"
                style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
              >
                <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {confirming ? (
              <div
                className="space-y-3 rounded-2xl border p-3.5"
                style={{ borderColor: 'var(--hw-danger)' }}
              >
                <p className="text-xs sm:text-sm font-semibold" style={{ color: 'var(--hw-danger)' }}>
                  Are you sure you want to submit this report
                  {alsoBlock ? ' and block this user' : ''}?
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirming(false)}
                    className="min-h-10 cursor-pointer rounded-full border px-4 py-2 text-xs sm:text-sm font-semibold"
                    style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-10 cursor-pointer rounded-full px-4 py-2 text-xs sm:text-sm font-bold text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--hw-danger)' }}
                  >
                    {submitting ? 'Submitting...' : 'Yes, Submit Report'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  className="min-h-11 cursor-pointer rounded-xl border px-4 py-2 text-sm font-semibold"
                  style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-11 cursor-pointer rounded-xl px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
                  style={{ backgroundColor: 'var(--hw-danger)' }}
                >
                  Submit Report
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </dialog>
  );
}
