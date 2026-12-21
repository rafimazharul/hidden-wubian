import { Loader2, RefreshCw } from 'lucide-react';

export function ServerWakeBanner({ onRetry, compact = false }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`hw-glass flex flex-col items-center justify-center gap-2.5 text-center ${
        compact ? 'rounded-2xl px-4 py-3 text-xs sm:text-sm' : 'mx-auto max-w-lg rounded-[28px] p-6 sm:p-8'
      }`}
    >
      <Loader2
        size={compact ? 18 : 28}
        className="animate-spin"
        style={{ color: 'var(--hw-accent)' }}
        aria-hidden="true"
      />
      <div className="space-y-1">
        <p className={compact ? 'font-semibold' : 'text-base font-bold'}>
          Waking up Hidden WUBian server...
        </p>
        <p className="text-xs leading-relaxed hw-text-muted">
          Our free backend sleeps after 15 minutes of inactivity and takes ~30–60 seconds to wake
          up. Retrying automatically...
        </p>
        <p lang="bn" className="text-xs leading-relaxed hw-text-muted">
          সার্ভার চালু হচ্ছে... ফ্রি সার্ভারে প্রথমবার চালু হতে ৩০–৬০ সেকেন্ড লাগতে পারে, একটু অপেক্ষা
          করুন।
        </p>
      </div>
      {typeof onRetry === 'function' && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
          style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
        >
          <RefreshCw size={13} aria-hidden="true" />
          Retry Now
        </button>
      )}
    </div>
  );
}
