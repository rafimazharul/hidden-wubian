import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo.jsx';

const CAMPUS_HINTS = [
  'Scanning campus corridors for a fellow WUBian...',
  'Checking the cafeteria, library & rooftop...',
  'Tuning the anonymous campus frequency...',
  'Someone from another department might be right around the corner...',
  'Pairing you with a real student right now...',
];

export function SearchingStage({
  searchInterests = [],
  interestFallbackActive = false,
  onlineCount = 0,
  statusBanner = '',
  onCancel,
}) {
  const [hintIndex, setHintIndex] = useState(0);
  const [fallbackCountdown, setFallbackCountdown] = useState(15);
  const matchingInterests = searchInterests.length > 0 && !interestFallbackActive;

  useEffect(() => {
    const timer = setInterval(() => {
      setHintIndex((prev) => (prev + 1) % CAMPUS_HINTS.length);
    }, 3200);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!matchingInterests) return undefined;
    setFallbackCountdown(15);
    const timer = setInterval(() => {
      setFallbackCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [matchingInterests, searchInterests]);

  return (
    <section
      aria-live="polite"
      className="hw-glass relative flex flex-1 flex-col items-center justify-center overflow-hidden rounded-[28px] p-6 text-center sm:p-10"
    >
      {/* Campus Beacon Radar animation (pure CSS transform & opacity only) */}
      <div
        className="relative flex h-44 w-44 items-center justify-center sm:h-48 sm:w-48"
        aria-hidden="true"
      >
        {/* Expanding sonar rings */}
        <span className="hw-radar-ring" style={{ animationDelay: '0s' }} />
        <span className="hw-radar-ring" style={{ animationDelay: '0.9s' }} />
        <span className="hw-radar-ring" style={{ animationDelay: '1.8s' }} />

        {/* Subtle static reference rings */}
        <span
          className="absolute inset-3 rounded-full border"
          style={{ borderColor: 'var(--hw-border)', opacity: 0.45 }}
        />
        <span
          className="absolute inset-9 rounded-full border"
          style={{ borderColor: 'var(--hw-border)', opacity: 0.35 }}
        />

        {/* Rotating conic radar sweep */}
        <span className="hw-radar-sweep" />

        {/* Pulsing anonymous student signal blips */}
        <span
          className="hw-radar-blip"
          style={{ top: '20%', right: '24%', animationDelay: '0.3s' }}
        />
        <span
          className="hw-radar-blip hw-radar-blip-warm"
          style={{ bottom: '24%', left: '19%', animationDelay: '1.2s' }}
        />
        <span
          className="hw-radar-blip"
          style={{ top: '56%', right: '14%', animationDelay: '2.0s' }}
        />

        {/* Center lantern crest orb */}
        <div
          className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full border shadow-md hw-surface-muted"
          style={{
            borderColor: 'var(--hw-accent)',
            boxShadow: '0 0 28px -6px var(--hw-accent)',
          }}
        >
          <BrandLogo size={38} showWordmark={false} />
        </div>
      </div>

      {/* Live online pill */}
      <div
        className="mt-4 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold hw-surface-muted"
        style={{ borderColor: 'var(--hw-glass-border)' }}
      >
        <span
          className="h-2 w-2 rounded-full animate-pulse"
          style={{ backgroundColor: 'var(--hw-accent)' }}
          aria-hidden="true"
        />
        <span>
          {onlineCount} {onlineCount === 1 ? 'WUBian' : 'WUBians'} online now
        </span>
      </div>

      <h2 className="mt-3.5 text-xl font-bold tracking-tight sm:text-2xl">
        {matchingInterests ? 'Tuning shared interests...' : 'Scanning for a fellow WUBian...'}
      </h2>

      {/* Rotating witty campus caption */}
      <p
        key={hintIndex}
        className="hw-pop-in mt-1.5 max-w-md text-xs leading-relaxed sm:text-sm hw-text-muted"
      >
        {statusBanner && interestFallbackActive
          ? statusBanner
          : CAMPUS_HINTS[hintIndex]}
      </p>

      {/* Active interest chips + 15s fallback countdown */}
      {matchingInterests && (
        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-1.5">
          {searchInterests.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold hw-surface-muted"
              style={{ borderColor: 'var(--hw-accent)', color: 'var(--hw-accent)' }}
            >
              <Sparkles size={11} aria-hidden="true" />
              {tag}
            </span>
          ))}
          {fallbackCountdown > 0 && (
            <span className="rounded-full px-2.5 py-1 text-[11px] font-medium hw-text-muted hw-surface-muted">
              Random fallback in {fallbackCountdown}s
            </span>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onCancel}
        className="mt-6 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-6 py-2.5 text-sm font-semibold transition-opacity hover:opacity-80"
        style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
      >
        <X size={15} aria-hidden="true" />
        Cancel Search
      </button>
    </section>
  );
}
