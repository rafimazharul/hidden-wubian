import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, AlertCircle, Lock, Loader2 } from 'lucide-react';
import { useSession } from '../context/SessionContext.jsx';
import { ServerWakeBanner } from '../components/ServerWakeBanner.jsx';

export function GatePage() {
  const { session, refreshSession } = useSession();
  const navigate = useNavigate();

  const [answer, setAnswer] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const answerRef = useRef(null);
  const adultRef = useRef(null);

  useEffect(() => {
    if (!session.loading && session.gateVerified && !session.banned && !session.maintenanceMode) {
      navigate('/chat', { replace: true });
    }
  }, [session.loading, session.gateVerified, session.banned, session.maintenanceMode, navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const trimmed = answer.trim();
    if (!trimmed) {
      setError('Please enter your answer to the campus question.');
      answerRef.current?.focus();
      return;
    }
    if (!isAdult) {
      setError('Please confirm that you agree to follow the Community Rules to enter.');
      adultRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/gate/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: trimmed, isAdult: true }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data?.error || 'Verification failed. Please try again.');
        answerRef.current?.focus();
        return;
      }

      await refreshSession();
      navigate('/chat', { replace: true });
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (session.loading) {
    if (session.wakingUp) {
      return <ServerWakeBanner onRetry={refreshSession} />;
    }
    return (
      <div className="hw-glass mx-auto max-w-lg rounded-[28px] p-8 text-center">
        <Loader2 size={24} className="mx-auto animate-spin" style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
        <p className="mt-3 text-sm hw-text-muted">Checking campus session...</p>
      </div>
    );
  }

  if (session.banned) {
    return (
      <div className="hw-glass mx-auto max-w-lg rounded-[28px] p-6 sm:p-8 space-y-3">
        <h1 className="text-xl font-bold" style={{ color: 'var(--hw-danger)' }}>
          Access Restricted
        </h1>
        <p className="text-sm hw-text-muted">
          This browser session has been banned from Hidden WUBian.
        </p>
        {session.banReason && (
          <p className="hw-surface-muted rounded-2xl p-3.5 text-sm">Reason: {session.banReason}</p>
        )}
      </div>
    );
  }

  if (session.maintenanceMode) {
    return (
      <div className="hw-glass mx-auto max-w-lg rounded-[28px] p-6 sm:p-8 space-y-3">
        <h1 className="text-xl font-bold">Maintenance Mode</h1>
        <p className="text-sm hw-text-muted">
          {session.maintenanceMessage || 'Hidden WUBian is temporarily paused for maintenance.'}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <section className="hw-glass rounded-[28px] p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="hw-surface-muted inline-flex h-11 w-11 items-center justify-center rounded-2xl">
            <ShieldCheck size={22} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Campus Gate</h1>
            <p className="text-xs hw-text-muted">Quick verification for WUB students</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="campus-answer" className="block text-sm font-semibold">
              {session.campusQuestion || 'What is the short name of our university?'}{' '}
              <span aria-hidden="true">*</span>
            </label>
            <p id="campus-hint" className="text-xs hw-text-muted">
              Case-insensitive. Only a secure hash is stored; your answer is never logged.
            </p>
            <input
              ref={answerRef}
              id="campus-answer"
              name="answer"
              type="text"
              required
              maxLength={120}
              autoComplete="off"
              enterKeyHint="done"
              value={answer}
              onChange={(e) => {
                setAnswer(e.target.value);
                if (error) setError('');
              }}
              aria-describedby="campus-hint"
              aria-invalid={error ? 'true' : 'false'}
              placeholder="Type your answer..."
              className="hw-input mt-1 w-full rounded-2xl border px-4 py-3"
            />
          </div>

          <div className="hw-surface-muted rounded-2xl p-4">
            <div className="flex items-start gap-3">
              <input
                ref={adultRef}
                id="age-confirm"
                name="isAdult"
                type="checkbox"
                checked={isAdult}
                onChange={(e) => {
                  setIsAdult(e.target.checked);
                  if (error) setError('');
                }}
                className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer"
              />
              <label htmlFor="age-confirm" className="cursor-pointer text-sm leading-snug">
                I confirm that I am a <strong>university student</strong> and agree to follow the{' '}
                <Link to="/rules" className="underline" style={{ color: 'var(--hw-accent)' }}>
                  Community Rules
                </Link>
                .
              </label>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border p-3.5 text-sm"
              style={{
                borderColor: 'var(--hw-danger)',
                color: 'var(--hw-danger)',
              }}
            >
              <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="hw-btn-primary w-full min-h-12 cursor-pointer rounded-full px-5 py-3 text-sm font-bold disabled:opacity-60"
          >
            {submitting ? 'Verifying...' : 'Verify & Enter Chat'}
          </button>
        </form>

        <div className="mt-5 flex items-start gap-2 text-xs hw-text-muted">
          <Lock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            No account, email, or phone number required. Your browser gets a private anonymous cookie.
            Read our{' '}
            <Link to="/privacy" className="underline" style={{ color: 'inherit' }}>
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </section>
    </div>
  );
}
