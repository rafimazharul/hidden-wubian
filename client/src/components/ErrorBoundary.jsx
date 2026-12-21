import { Component } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('[UI] Unexpected render error:', error?.message || error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="relative flex min-h-dvh items-center justify-center p-4">
        <div className="hw-ambient-bg" aria-hidden="true">
          <div className="hw-ambient-blob hw-ambient-blob-1" />
          <div className="hw-ambient-blob hw-ambient-blob-2" />
          <div className="hw-ambient-pattern" />
        </div>

        <section className="hw-glass max-w-md rounded-[28px] p-7 text-center space-y-4">
          <span
            className="hw-surface-muted mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-warm)' }}
          >
            <AlertTriangle size={28} aria-hidden="true" />
          </span>
          <h1 className="text-xl font-bold">Something went sideways</h1>
          <p className="text-sm hw-text-muted">
            The page ran into an unexpected error. Refreshing usually fixes it right away.
          </p>
          <p lang="bn" className="text-xs hw-text-muted">
            দুঃখিত, পেজটি লোড হতে একটু সমস্যা হয়েছে। নিচের বাটনে চাপ দিয়ে রিলোড করুন।
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="hw-btn-primary inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-bold"
            >
              <RefreshCw size={15} aria-hidden="true" />
              Reload Page
            </button>
            <a
              href="/"
              className="hw-surface-muted inline-flex min-h-11 items-center gap-1.5 rounded-full border px-5 py-2.5 text-sm font-semibold no-underline"
              style={{ borderColor: 'var(--hw-glass-border)', color: 'var(--hw-text)' }}
            >
              <Home size={15} aria-hidden="true" />
              Home
            </a>
          </div>
        </section>
      </div>
    );
  }
}
