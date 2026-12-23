import { Link } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { useSession } from '../context/SessionContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { ServerWakeBanner } from '../components/ServerWakeBanner.jsx';

function CampusNightIllustration() {
  return (
    <div
      className="mx-auto w-full max-w-[360px] overflow-hidden rounded-[28px] shadow-lg"
      style={{
        boxShadow: '0 20px 44px -18px rgba(7, 46, 41, 0.35)',
      }}
    >
      <svg
        viewBox="0 0 400 380"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Two anonymous students in campus buildings connected by a quiet conversation arc under a crescent moon"
        className="block h-auto w-full"
      >
        {/* Deep calm night sky */}
        <rect width="400" height="380" fill="#0B3B36" />

        {/* Subtle stars */}
        <circle cx="48" cy="48" r="1.8" fill="#E6F4F1" fillOpacity="0.65" />
        <circle cx="96" cy="34" r="1.2" fill="#E6F4F1" fillOpacity="0.45" />
        <circle cx="148" cy="64" r="1.4" fill="#E6F4F1" fillOpacity="0.55" />
        <circle cx="195" cy="40" r="1.8" fill="#E6F4F1" fillOpacity="0.6" />
        <circle cx="242" cy="76" r="1.3" fill="#E6F4F1" fillOpacity="0.45" />
        <circle cx="272" cy="52" r="1.2" fill="#E6F4F1" fillOpacity="0.5" />
        <circle cx="72" cy="94" r="1.3" fill="#E6F4F1" fillOpacity="0.4" />
        <circle cx="352" cy="118" r="1.4" fill="#E6F4F1" fillOpacity="0.45" />
        <circle cx="122" cy="118" r="1.2" fill="#E6F4F1" fillOpacity="0.35" />
        <circle cx="364" cy="62" r="1.3" fill="#E6F4F1" fillOpacity="0.4" />

        {/* Warm crescent moon */}
        <path
          d="M323 44C307.5 46.8 296 60.4 296 76.6C296 95 310.9 110 329.3 110C338.8 110 347.4 106 353.5 99.6C341.4 100.8 329.6 93.3 326.1 81.2C322.6 69 327.6 56.1 337.9 49.4C333.2 46.2 328.2 44.3 323 44Z"
          fill="#FDE6A8"
        />

        {/* Left campus building */}
        <rect x="34" y="170" width="102" height="176" rx="10" fill="#134E48" />
        {/* Middle campus building */}
        <rect x="150" y="214" width="100" height="132" rx="10" fill="#10443E" />
        {/* Right campus building */}
        <rect x="266" y="136" width="100" height="210" rx="10" fill="#134E48" />

        {/* Left building windows */}
        {[190, 224, 258, 292].map((y) =>
          [50, 78, 106].map((x) => (
            <rect
              key={`l-${x}-${y}`}
              x={x}
              y={y}
              width="16"
              height="20"
              rx="4"
              fill="#0B332F"
            />
          ))
        )}

        {/* Middle building windows */}
        {[232, 264, 296].map((y) =>
          [166, 192, 218].map((x) => (
            <rect
              key={`m-${x}-${y}`}
              x={x}
              y={y}
              width="16"
              height="18"
              rx="4"
              fill="#0B332F"
            />
          ))
        )}

        {/* Right building windows */}
        {[156, 190, 224, 258, 292].map((y) =>
          [282, 310, 338].map((x) => (
            <rect
              key={`r-${x}-${y}`}
              x={x}
              y={y}
              width="16"
              height="20"
              rx="4"
              fill="#0B332F"
            />
          ))
        )}

        {/* Glowing dotted conversation arc connecting the two students */}
        <path
          d="M89 204C122 104 264 102 315 186"
          stroke="#F8D26A"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="1 10"
        />

        {/* Lit left student window */}
        <rect x="70" y="206" width="32" height="36" rx="7" fill="#F8D26A" />
        <circle cx="86" cy="220" r="5" fill="#0B3B36" />
        <path
          d="M77 242C77 235.5 81 231.5 86 231.5C91 231.5 95 235.5 95 242"
          fill="#0B3B36"
        />

        {/* Lit right student window */}
        <rect x="298" y="176" width="32" height="36" rx="7" fill="#F8D26A" />
        <circle cx="314" cy="190" r="5" fill="#0B3B36" />
        <path
          d="M305 212C305 205.5 309 201.5 314 201.5C319 201.5 323 205.5 323 212"
          fill="#0B3B36"
        />

        {/* Soft curved ground */}
        <path d="M0 342Q200 322 400 342V380H0V342Z" fill="#072B27" />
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
    <div className="mx-auto max-w-4xl space-y-10 sm:space-y-14">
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

      {/* Minimal, spacious 2-column hero on desktop, clean stacked hero on mobile */}
      <section className="grid items-center gap-10 pt-2 sm:pt-4 md:grid-cols-12 md:gap-8">
        <div className="md:col-span-7">
          {socketConnected && (
            <div className="mb-4 inline-flex items-center gap-2 text-xs font-semibold hw-text-muted">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--hw-accent)' }}
              />
              <span>
                {onlineCount} {onlineCount === 1 ? 'WUBian' : 'WUBians'} online now
              </span>
            </div>
          )}

          <h1 className="text-4xl font-bold tracking-tight leading-[1.08] sm:text-5xl md:text-[54px]">
            Talk freely.
            <br />
            Stay hidden.
          </h1>

          <p className="mt-4 max-w-md text-base leading-relaxed sm:text-lg hw-text-muted">
            A quiet place to chat one-to-one with a fellow WUBian. No account, no email, no phone
            number.
          </p>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              to={primaryHref}
              className="hw-btn-primary inline-flex min-h-12 w-full items-center justify-center rounded-full px-7 py-3 text-sm font-bold no-underline sm:w-auto sm:text-base"
            >
              {primaryLabel}
            </Link>

            <Link
              to="/faq"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-full border px-7 py-3 text-sm font-semibold no-underline transition-opacity hover:opacity-80 sm:w-auto sm:text-base"
              style={{
                borderColor: 'var(--hw-accent)',
                color: 'var(--hw-accent)',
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
      </section>

      {/* Clean minimal 3-column feature strip with subtle top divider */}
      <section
        className="grid gap-7 border-t pt-8 sm:grid-cols-3 sm:gap-8 sm:pt-10"
        style={{ borderColor: 'var(--hw-border)' }}
      >
        <div>
          <h2 className="text-base font-bold">No account</h2>
          <p className="mt-1.5 text-sm leading-relaxed hw-text-muted">
            We never ask for your name, student ID, email or phone.
          </p>
        </div>

        <div>
          <h2 className="text-base font-bold">Interests or random</h2>
          <p className="mt-1.5 text-sm leading-relaxed hw-text-muted">
            Add up to 5 interests, or jump into a random chat.
          </p>
        </div>

        <div>
          <h2 className="text-base font-bold">Earn friends</h2>
          <p className="mt-1.5 text-sm leading-relaxed hw-text-muted">
            Exchange 5 messages each to unlock Add Friend.
          </p>
        </div>
      </section>
    </div>
  );
}
