import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Eye, EyeOff, AlertCircle, Loader2 } from 'lucide-react';
import { TurnstileWidget, TURNSTILE_SITE_KEY } from '../components/TurnstileWidget.jsx';

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/me', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data?.authenticated) {
          navigate('/archive/dashboard', { replace: true });
          return;
        }
        setConfigured(data?.configured !== false);
        setChecking(false);
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Enter both admin email and password.');
      return;
    }
    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setError('Please complete the human verification check.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          turnstileToken: turnstileToken || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        turnstileRef.current?.reset();
        setError(data?.error || 'Login failed.');
        return;
      }
      navigate('/archive/dashboard', { replace: true });
    } catch {
      setError('Could not connect to server.');
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return (
      <div className="hw-glass mx-auto max-w-md rounded-[28px] p-8 text-center">
        <Loader2 size={24} className="mx-auto animate-spin" style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
        <p className="mt-3 text-sm hw-text-muted">Checking archive session...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <section className="hw-glass rounded-[28px] p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="hw-surface-muted inline-flex h-11 w-11 items-center justify-center rounded-2xl">
            <Lock size={20} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Archive Access</h1>
            <p className="text-xs hw-text-muted">Authorized administrator only</p>
          </div>
        </div>

        {!configured && (
          <div
            role="alert"
            className="mt-5 rounded-2xl border p-3.5 text-xs leading-relaxed"
            style={{ borderColor: 'var(--hw-warm)', color: 'var(--hw-warm)' }}
          >
            Admin credentials are not configured yet. Set <code>ADMIN_EMAIL</code> and{' '}
            <code>ADMIN_PASSWORD_HASH</code> in your <code>.env</code> file (run{' '}
            <code>npm run hash-password</code> locally) and restart the server.
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="admin-email" className="block text-sm font-semibold">
              Admin Email
            </label>
            <input
              id="admin-email"
              name="email"
              type="email"
              required
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError('');
              }}
              className="hw-input w-full rounded-2xl border px-4 py-3"
              placeholder="admin@example.com"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="admin-password" className="block text-sm font-semibold">
                Password
              </label>
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium hw-text-muted hover:opacity-80"
              >
                {showPassword ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              id="admin-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              className="hw-input w-full rounded-2xl border px-4 py-3"
              placeholder="Enter password"
            />
          </div>

          <TurnstileWidget
            ref={turnstileRef}
            action="archive-login"
            onToken={(token) => {
              setTurnstileToken(token);
              if (token && error) setError('');
            }}
          />

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border p-3.5 text-sm"
              style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
            >
              <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !configured}
            className="hw-btn-primary w-full min-h-12 cursor-pointer rounded-full px-5 py-3 text-sm font-bold disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </section>
    </div>
  );
}
