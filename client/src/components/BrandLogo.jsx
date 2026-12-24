import { useId } from 'react';

/**
 * Original geometric brand emblem for Hidden WUBian.
 * Depicts a quiet lantern-crest speech bubble with a stylized "W" beacon inside.
 */
export function BrandLogo({ size = 36, showWordmark = true }) {
  const gradId = `hwCrestGrad-${useId().replace(/:/g, '')}`;

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id={gradId} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0d7a6f" />
            <stop offset="100%" stopColor="#1e3a8a" />
          </linearGradient>
        </defs>
        <path
          d="M24 4C12.95 4 4 12.16 4 22.22c0 4.66 1.93 8.91 5.1 12.14L7.4 43.2a1.2 1.2 0 0 0 1.72 1.3l8.53-4.18A21.5 21.5 0 0 0 24 40.44c11.05 0 20-8.16 20-18.22C44 12.16 35.05 4 24 4Z"
          fill={`url(#${gradId})`}
        />
        <path
          d="M13.5 16.5L17.8 29L24 19.5L30.2 29L34.5 16.5"
          stroke="#5eead4"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="13" r="2.2" fill="#fbbf24" />
      </svg>
      {showWordmark && (
        <span className="flex flex-col leading-tight">
          <span className="text-[15px] sm:text-base font-bold tracking-tight whitespace-nowrap leading-tight">
            Hidden WUBian
          </span>
          <span className="text-[9.5px] sm:text-[10px] font-medium hw-text-muted whitespace-nowrap leading-tight">
            Anonymous Campus Chat
          </span>
        </span>
      )}
    </span>
  );
}
