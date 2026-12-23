import { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus, X, CheckCircle2, AlertCircle } from 'lucide-react';

const CATEGORIES = [
  { value: 'general', label: 'General' },
  { value: 'bug', label: 'Bug Report' },
  { value: 'feature', label: 'Feature Idea' },
  { value: 'ui', label: 'UI / Design' },
];

export function FeedbackDialog({ open, onClose }) {
  const dialogRef = useRef(null);
  const [category, setCategory] = useState('general');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setCategory('general');
      setMessage('');
      setError('');
      setSubmitted(false);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setError('Please write at least 3 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const page = typeof window !== 'undefined' ? window.location.pathname.slice(0, 80) : '';
      const res = await fetch('/api/feedback', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          message: trimmed,
          page,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Could not send feedback. Please try again.');
        return;
      }
      setSubmitted(true);
    } catch {
      setError('Network error while sending feedback. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      aria-labelledby="feedback-dialog-title"
      className="hw-dialog m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl p-0"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="hw-surface-muted inline-flex h-10 w-10 items-center justify-center rounded-2xl"
              style={{ color: 'var(--hw-accent)' }}
            >
              <MessageSquarePlus size={19} aria-hidden="true" />
            </span>
            <div>
              <h2 id="feedback-dialog-title" className="text-lg font-bold">
                Send Feedback
              </h2>
              <p className="text-xs hw-text-muted">
                Share a bug, idea, or suggestion anonymously.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback dialog"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full hw-text-muted hover:opacity-80"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {submitted ? (
          <div className="mt-5 space-y-4">
            <div
              role="status"
              className="hw-surface-muted flex items-start gap-2.5 rounded-2xl p-4 text-sm"
            >
              <CheckCircle2
                size={18}
                className="mt-0.5 shrink-0"
                style={{ color: 'var(--hw-accent)' }}
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">Thank you for your feedback!</p>
                <p className="mt-1 text-xs hw-text-muted">
                  Your message has been delivered to the Hidden WUBian admin dashboard.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="hw-btn-primary w-full min-h-11 cursor-pointer rounded-full px-5 py-2.5 text-sm font-bold"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <fieldset className="space-y-2 border-0 p-0 m-0">
              <legend className="text-xs font-semibold hw-text-muted">Topic</legend>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((item) => {
                  const selected = category === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setCategory(item.value)}
                      aria-pressed={selected}
                      className="min-h-8 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-opacity hover:opacity-90"
                      style={
                        selected
                          ? {
                              borderColor: 'var(--hw-accent)',
                              backgroundColor: 'var(--hw-surface-muted)',
                              color: 'var(--hw-accent)',
                              boxShadow: '0 0 0 1px var(--hw-accent)',
                            }
                          : {
                              borderColor: 'var(--hw-border)',
                              color: 'var(--hw-text)',
                            }
                      }
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="space-y-1.5">
              <label htmlFor="feedback-message" className="block text-xs font-semibold hw-text-muted">
                Your Message
              </label>
              <textarea
                id="feedback-message"
                rows={4}
                maxLength={1000}
                required
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Tell us what you liked, found broken, or want added..."
                className="hw-input w-full resize-none rounded-2xl border p-3 text-sm"
              />
              <div className="text-right text-[11px] hw-text-muted">{message.length}/1000</div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-2xl border p-3 text-xs"
                style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-10 cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold"
                style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || message.trim().length < 3}
                className="hw-btn-primary min-h-10 cursor-pointer rounded-full px-5 py-2 text-xs font-bold disabled:opacity-50"
              >
                {submitting ? 'Sending...' : 'Submit Feedback'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
