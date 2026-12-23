import { Link } from 'react-router-dom';
import { Megaphone, ShieldCheck, Sparkles, Users, ArrowRight } from 'lucide-react';
import { useSession } from '../context/SessionContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { ServerWakeBanner } from '../components/ServerWakeBanner.jsx';

function CampusNightIllustration() {
  return (
    <div
      className="mx-auto w-full max-w-[340px] overflow-hidden rounded-[26px] border p-1.5"
      style={{
        borderColor: 'var(--hw-glass-border)',
        backgroundColor: 'var(--hw-surface-muted)',
        boxShadow: '0 18px 40px -18px rgba(10, 48, 58, 0.35)',
      }}
    >
      <svg
        viewBox="0 0 400 370"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Two anonymous students in campus buildings connected by a quiet conversation arc under a crescent moon"
        className="block h-auto w-full rounded-[20px]"
      >
        <defs>
          {/* Matches our original mint-to-ocean-blue palette in a deep night tone */}
          <linearGradient id="hw-sky-grad" x1="0" y1="0" x2="400" y2="370" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#082430" />
            <stop offset="55%" stopColor="#0B3B44" />
            <stop offset="100%" stopColor="#0E4E4A" />
          </linearGradient>
          <radialGradient id="hw-moon-glow" cx="326" cy="76" r="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#5EEAD4" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#5EEAD4" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="hw-arc-grad" x1="88" y1="200" x2="314" y2="180" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="50%" stopColor="#FDE68A" />
            <stop offset="100%" stopColor="#5EEAD4" />
          </linearGradient>
        </defs>

        <rect width="400" height="370" fill="url(#hw-sky-grad)" />
        <circle cx="326" cy="76" r="76" fill="url(#hw-moon-glow)" />

        {/* Subtle stars */}
        <circle cx="48" cy="48" r="1.8" fill="#CCFBF1" fillOpacity="0.7" />
        <circle cx="96" cy="34" r="1.2" fill="#BAE6FD" fillOpacity="0.5" />
        <circle cx="148" cy="62" r="1.5" fill="#CCFBF1" fillOpacity="0.6" />
        <circle cx="195" cy="38" r="1.8" fill="#E0F2FE" fillOpacity="0.65" />
        <circle cx="242" cy="74" r="1.3" fill="#CCFBF1" fillOpacity="0.5" />
        <circle cx="272" cy="50" r="1.2" fill="#BAE6FD" fillOpacity="0.55" />
        <circle cx="72" cy="92" r="1.3" fill="#E0F2FE" fillOpacity="0.45" />
        <circle cx="354" cy="116" r="1.4" fill="#CCFBF1" fillOpacity="0.5" />
        <circle cx="122" cy="116" r="1.2" fill="#BAE6FD" fillOpacity="0.4" />

        {/* Soft glowing crescent moon */}
        <path
          d="M323 42C307.5 44.8 296 58.4 296 74.6C296 93 310.9 108 329.3 108C338.8 108 347.4 104 353.5 97.6C341.4 98.8 329.6 91.3 326.1 79.2C322.6 67 327.6 54.1 337.9 47.4C333.2 44.2 328.2 42.3 323 42Z"
          fill="#FEF0C7"
        />

        {/* Campus buildings in translucent teal-slate tones */}
        <rect x="34" y="166" width="102" height="172" rx="12" fill="#124E56" />
        <rect x="150" y="210" width="100" height="128" rx="12" fill="#0E404A" />
        <rect x="266" y="132" width="100" height="206" rx="12" fill="#124E56" />

        {/* Building windows */}
        {[186, 220, 254, 288].map((y) =>
          [50, 78, 106].map((x) => (
            <rect key={`l-${x}-${y}`} x={x} y={y} width="16" height="20" rx="4" fill="#092E36" />
          ))
        )}
        {[228, 260, 292].map((y) =>
          [166, 192, 218].map((x) => (
            <rect key={`m-${x}-${y}`} x={x} y={y} width="16" height="18" rx="4" fill="#082830" />
          ))
        )}
        {[152, 186, 220, 254, 288].map((y) =>
          [282, 310, 338].map((x) => (
            <rect key={`r-${x}-${y}`} x={x} y={y} width="16" height="20" rx="4" fill="#092E36" />
          ))
        )}

        {/* Glowing dotted conversation arc */}
        <path
          d="M89 200C122 100 264 98 315 182"
          stroke="url(#hw-arc-grad)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="1 10"
        />

        {/* Lit left student window */}
        <rect x="70" y="202" width="32" height="36" rx="8" fill="#5EEAD4" />
        <circle cx="86" cy="216" r="5" fill="#082830" />
        <path
          d="M77 238C77 231.5 81 227.5 86 227.5C91 227.5 95 231.5 95 238"
          fill="#082830"
        />

        {/* Lit right student window */}
        <rect x="298" y="172" width="32" height="36" rx="8" fill="#FDE68A" />
        <circle cx="314" cy="186" r="5" fill="#082830" />
        <path
          d="M305 208C305 201.5 309 197.5 314 197.5C319 197.5 323 201.5 323 208"
          fill="#082830"
        />

        {/* Soft curved ground */}
        <path d="M0 336Q200 316 400 336V370H0V336Z" fill="#06222B" />
      </svg>
    </div>
  );
}

export function LandingPage() {
  const { session, refreshSession } = useSession();
  const { socketConnected, onlineCount } = useSocket();

  const primaryHref = session.gateVerified ? '/chat' : '/gate';
  const primaryLabel = session.gateVerified ? 'Continue to chat' : 'Start anonymous chat';

  return (
    <div className="mx-auto max-w-4xl space-y-5 sm:space-y-6">
      {session.wakingUp && <ServerWakeBanner compact onRetry={refreshSession} />}

      {session.announcement && (
        <div
          role="status"
          className="hw-glass flex items-start gap-3 rounded-2xl px-4 py-3 text-sm"
        >
          <Megaphone
            size={17}
            className="mt-0.5 shrink-0"
            style={{ color: 'var(--hw-accent)' }}
            aria-hidden="true"
          />
          <p className="leading-snug">{session.announcement}</p>
        </div>
      )}

      {/* iPhone Control Center glass hero with clean 2-column split */}
      <section className="hw-glass rounded-[30px] p-6 sm:p-9 md:p-10">
        <div className="grid items-center gap-8 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-7">
            <div
              className="inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold hw-surface-muted"
              style={{ borderColor: 'var(--hw-glass-border)' }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: socketConnected ? 'var(--hw-accent)' : 'var(--hw-warm)' }}
              />
              {socketConnected
                ? `${onlineCount} ${onlineCount === 1 ? 'WUBian' : 'WUBians'} online now`
                : 'Hidden WUBian · Campus Students Only'}
            </div>

            <h1 className="mt-5 text-4xl font-bold tracking-tight leading-[1.08] sm:text-5xl">
              Talk freely.
              <br />
              Stay hidden.
            </h1>

            <p className="mt-3.5 max-w-md text-sm leading-relaxed sm:text-base hw-text-muted">
              A quiet place to chat one-to-one with a fellow WUBian. No account, no email, no phone
              number.
            </p>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <Link
                to={primaryHref}
                className="hw-btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold no-underline sm:w-auto sm:text-base"
              >
                <span>{primaryLabel}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>

              <Link
                to="/faq"
                className="hw-surface-muted inline-flex min-h-12 w-full items-center justify-center rounded-full border px-6 py-3 text-sm font-semibold no-underline transition-opacity hover:opacity-85 sm:w-auto sm:text-base"
                style={{
                  borderColor: 'var(--hw-glass-border)',
                  color: 'var(--hw-text)',
                }}
              >
                How it works
              </Link>
            </div>

            <p className="mt-4 text-center text-xs hw-text-muted sm:text-left">
              Campus students only. Answer 2 quick questions to enter.
            </p>
          </div>

          <div className="md:col-span-5">
            <CampusNightIllustration />
          </div>
        </div>
      </section>

      {/* 3 crisp iPhone Control Center glass feature tiles */}
      <section className="grid gap-3.5 sm:grid-cols-3">
        <article className="hw-glass rounded-3xl p-5">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-accent)' }}
          >
            <ShieldCheck size={20} aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-sm font-bold">No account</h2>
          <p className="mt-1 text-xs leading-relaxed hw-text-muted">
            We never ask for your name, student ID, email or phone.
          </p>
        </article>

        <article className="hw-glass rounded-3xl p-5">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-accent)' }}
          >
            <Sparkles size={20} aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-sm font-bold">Interests or random</h2>
          <p className="mt-1 text-xs leading-relaxed hw-text-muted">
            Add up to 5 interests, or jump into a random chat.
          </p>
        </article>

        <article className="hw-glass rounded-3xl p-5">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-accent)' }}
          >
            <Users size={20} aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-sm font-bold">Earn friends</h2>
          <p className="mt-1 text-xs leading-relaxed hw-text-muted">
            Exchange 5 messages each to unlock Add Friend.
          </p>
        </article>
      </section>
    </div>
  );
}
