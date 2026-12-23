import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const STORAGE_KEY = 'color-scheme';

function getSystemScheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredScheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function applyMetaScheme(stored) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', stored ?? 'light dark');
  }
}

export function ThemeToggle({ variant = 'pill' }) {
  const [stored, setStored] = useState(() => readStoredScheme());
  const [system, setSystem] = useState(() => getSystemScheme());

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = (e) => setSystem(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', onSystemChange);

    const onStorage = (e) => {
      if (e.key === STORAGE_KEY) {
        const next = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null;
        setStored(next);
        applyMetaScheme(next);
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mq.removeEventListener('change', onSystemChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const effective = stored ?? system;

  function handleToggle() {
    const target = effective === 'dark' ? 'light' : 'dark';
    const currentSystem = getSystemScheme();
    const nextStored = target === currentSystem ? null : target;

    try {
      if (nextStored === null) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, nextStored);
      }
    } catch {
      // Apply in-memory even if storage is restricted
    }

    setStored(nextStored);
    applyMetaScheme(nextStored);
  }

  if (variant === 'menu') {
    return (
      <button
        type="button"
        onClick={handleToggle}
        className="flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium transition-opacity hover:opacity-80"
        style={{ color: 'var(--hw-text)' }}
      >
        <span className="inline-flex items-center gap-2.5">
          {effective === 'dark' ? (
            <Sun size={16} aria-hidden="true" />
          ) : (
            <Moon size={16} aria-hidden="true" />
          )}
          <span>Theme</span>
        </span>
        <span className="hw-surface-muted rounded-full px-2.5 py-0.5 text-xs font-semibold hw-text-muted">
          {effective === 'dark' ? 'Light' : 'Dark'}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={effective === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={effective === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      className="hw-surface-muted inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-opacity hover:opacity-80"
      style={{
        borderColor: 'var(--hw-glass-border)',
        color: 'var(--hw-text)',
      }}
    >
      {effective === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
      <span className="hidden sm:inline">{effective === 'dark' ? 'Light' : 'Dark'}</span>
    </button>
  );
}
