import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, AlertCircle, Lock, Loader2, CheckCircle2, ArrowRight } from 'lucide-react';
import { useSession } from '../context/SessionContext.jsx';
import { ServerWakeBanner } from '../components/ServerWakeBanner.jsx';
import { TurnstileWidget, TURNSTILE_SITE_KEY } from '../components/TurnstileWidget.jsx';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function GatePage() {
  const { session, refreshSession } = useSession();
  const navigate = useNavigate();

  const questions = Array.isArray(session.campusQuestions) ? session.campusQuestions : [];
  const totalQuestions = questions.length;

  const [passedCount, setPassedCount] = useState(0);
  const [selectedOption, setSelectedOption] = useState('');
  const [fallbackAnswer, setFallbackAnswer] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [passBanner, setPassBanner] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');

  const adultRef = useRef(null);
  const turnstileRef = useRef(null);

  useEffect(() => {
    if (!session.loading && session.gateVerified && !session.banned && !session.maintenanceMode) {
      navigate('/chat', { replace: true });
    }
  }, [session.loading, session.gateVerified, session.banned, session.maintenanceMode, navigate]);

  // Sync server-tracked step progress on load/refresh
  useEffect(() => {
    if (!session.loading && typeof session.gatePassedCount === 'number') {
      setPassedCount(session.gatePassedCount);
      if (session.gatePassedCount > 0 && totalQuestions > 0 && session.gatePassedCount < totalQuestions) {
        setPassBanner(`${session.gatePassedCount} of ${totalQuestions} passed!`);
      }
    }
  }, [session.loading, session.gatePassedCount, totalQuestions]);

  const currentStep = totalQuestions > 0 ? Math.min(passedCount, totalQuestions - 1) : 0;
  const currentQuestion = totalQuestions > 0 ? questions[currentStep] : null;
  const isFinalStep = totalQuestions === 0 || currentStep === totalQuestions - 1;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const chosen = totalQuestions > 0 ? selectedOption.trim() : fallbackAnswer.trim();
    if (!chosen) {
      setError(
        totalQuestions > 0
          ? 'Please select one of the 4 options.'
          : 'Please enter your answer to the campus question.'
      );
      return;
    }

    if (isFinalStep && !isAdult) {
      setError(
        'Please confirm that you are a university student and agree to the FAQ & Community Guidelines.'
      );
      adultRef.current?.focus();
      return;
    }

    if (isFinalStep && TURNSTILE_SITE_KEY && !turnstileToken) {
      setError('Please complete the human verification check below.');
      return;
    }

    setSubmitting(true);
    try {
      const payload =
        totalQuestions > 0
          ? {
              step: currentStep,
              answer: chosen,
              isAdult: isFinalStep ? true : undefined,
              turnstileToken: isFinalStep ? turnstileToken || undefined : undefined,
            }
          : { answer: chosen, isAdult: true, turnstileToken: turnstileToken || undefined };

      const res = await fetch('/api/gate/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        if (typeof data?.passedCount === 'number') {
          setPassedCount(data.passedCount);
        }
        // Turnstile tokens are single-use: always get a fresh one after a failed final attempt
        if (isFinalStep) turnstileRef.current?.reset();
        setError(data?.error || 'Incorrect answer. Please try again.');
        return;
      }

      if (data.verified) {
        setPassedCount(totalQuestions || 1);
        setPassBanner(
          totalQuestions > 0 ? `${totalQuestions} of ${totalQuestions} passed!` : 'Verified!'
        );
        await refreshSession();
        navigate('/chat', { replace: true });
        return;
      }

      // Advance cleanly to next question and display "1 of 3 passed!" / "2 of 3 passed!"
      const nextPassed =
        typeof data.passedCount === 'number' ? data.passedCount : currentStep + 1;
      setPassedCount(nextPassed);
      setSelectedOption('');
      setPassBanner(data.message || `${nextPassed} of ${totalQuestions} passed!`);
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
        <Loader2
          size={24}
          className="mx-auto animate-spin"
          style={{ color: 'var(--hw-accent)' }}
          aria-hidden="true"
        />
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
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="hw-surface-muted inline-flex h-11 w-11 items-center justify-center rounded-2xl">
              <ShieldCheck size={22} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Campus Gate</h1>
              <p className="text-xs hw-text-muted">
                {totalQuestions > 0
                  ? `Answer ${totalQuestions} quick campus questions to enter`
                  : 'Quick verification for WUB students'}
              </p>
            </div>
          </div>

          {totalQuestions > 0 && (
            <span
              className="hw-surface-muted rounded-full px-3 py-1 text-xs font-bold"
              style={{ color: 'var(--hw-accent)' }}
            >
              {passedCount} of {totalQuestions} passed
            </span>
          )}
        </div>

        {/* 3-step visual progress bar */}
        {totalQuestions > 0 && (
          <div className="mt-5 flex items-center gap-2" aria-label={`Progress: ${passedCount} of ${totalQuestions} passed`}>
            {questions.map((_, idx) => {
              const done = idx < passedCount;
              const active = idx === currentStep;
              return (
                <div
                  key={idx}
                  className="h-2 flex-1 rounded-full transition-opacity"
                  style={{
                    backgroundColor: done
                      ? 'var(--hw-accent)'
                      : active
                        ? 'var(--hw-accent)'
                        : 'var(--hw-border)',
                    opacity: done ? 1 : active ? 0.45 : 0.4,
                  }}
                />
              );
            })}
          </div>
        )}

        {passBanner && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold hw-surface-muted"
            style={{ color: 'var(--hw-accent)' }}
          >
            <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
            <span>{passBanner}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
          {currentQuestion ? (
            <fieldset className="space-y-3 border-0 p-0 m-0">
              <legend className="text-sm sm:text-base font-bold leading-snug">
                <span className="mr-1.5 text-xs font-semibold uppercase tracking-wide hw-text-muted">
                  Q{currentStep + 1}/{totalQuestions}
                </span>
                {currentQuestion.prompt}
              </legend>

              <div className="grid gap-2.5">
                {currentQuestion.options.map((opt, idx) => {
                  const chosen = selectedOption === opt;
                  return (
                    <button
                      key={`${currentStep}-${idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedOption(opt);
                        if (error) setError('');
                      }}
                      aria-pressed={chosen}
                      className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-left text-sm font-medium transition-opacity hover:opacity-90"
                      style={
                        chosen
                          ? {
                              borderColor: 'var(--hw-accent)',
                              backgroundColor: 'var(--hw-surface-muted)',
                              color: 'var(--hw-text)',
                              boxShadow: '0 0 0 1px var(--hw-accent)',
                            }
                          : {
                              borderColor: 'var(--hw-border)',
                              backgroundColor: 'transparent',
                              color: 'var(--hw-text)',
                            }
                      }
                    >
                      <span
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                        style={
                          chosen
                            ? {
                                backgroundColor: 'var(--hw-accent)',
                                color: 'var(--hw-accent-contrast)',
                              }
                            : {
                                backgroundColor: 'var(--hw-surface-muted)',
                                color: 'var(--hw-text-muted)',
                              }
                        }
                      >
                        {OPTION_LETTERS[idx] || idx + 1}
                      </span>
                      <span className="flex-1">{opt}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="campus-answer" className="block text-sm font-semibold">
                {session.campusQuestion || 'What is the short name of our university?'}{' '}
                <span aria-hidden="true">*</span>
              </label>
              <input
                id="campus-answer"
                name="answer"
                type="text"
                required
                maxLength={120}
                autoComplete="off"
                value={fallbackAnswer}
                onChange={(e) => {
                  setFallbackAnswer(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Type your answer..."
                className="hw-input mt-1 w-full rounded-2xl border px-4 py-3"
              />
            </div>
          )}

          {isFinalStep && (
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
                  <Link to="/faq" className="underline" style={{ color: 'var(--hw-accent)' }}>
                    FAQ & Community Guidelines
                  </Link>
                  .
                </label>
              </div>
            </div>
          )}

          {isFinalStep && (
            <TurnstileWidget
              ref={turnstileRef}
              action="campus-gate"
              onToken={(token) => {
                setTurnstileToken(token);
                if (token && error) setError('');
              }}
            />
          )}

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
            className="hw-btn-primary inline-flex w-full min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold disabled:opacity-60"
          >
            <span>
              {submitting
                ? 'Checking...'
                : isFinalStep
                  ? 'Verify & Enter Chat'
                  : 'Check & Next Question'}
            </span>
            {!submitting && <ArrowRight size={16} aria-hidden="true" />}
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
