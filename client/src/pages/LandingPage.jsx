import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  MessageSquareText,
  Users,
  Sparkles,
  Megaphone,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { useSession } from '../context/SessionContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { ServerWakeBanner } from '../components/ServerWakeBanner.jsx';

export function LandingPage() {
  const { session, refreshSession } = useSession();
  const { socketConnected, onlineCount } = useSocket();

  const primaryHref = session.gateVerified ? '/chat' : '/gate';
  const primaryLabel = session.gateVerified ? 'Continue to Chat' : 'Start Anonymous Chat';

  return (
    <div className="mx-auto max-w-2xl space-y-6 sm:space-y-8">
      {session.wakingUp && <ServerWakeBanner compact onRetry={refreshSession} />}

      {session.announcement && (
        <div
          role="status"
          className="hw-glass flex items-start gap-3 rounded-2xl px-4 py-3.5 text-sm"
        >
          <Megaphone
            size={18}
            className="mt-0.5 shrink-0"
            style={{ color: 'var(--hw-accent)' }}
            aria-hidden="true"
          />
          <p className="leading-snug">{session.announcement}</p>
        </div>
      )}

      {/* Calm, chat-first glass hero */}
      <section className="hw-glass rounded-[28px] px-6 py-9 text-center sm:px-10 sm:py-12">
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
            : 'Hidden WUBian · Anonymous Campus Chat'}
        </div>

        <h1 className="mx-auto mt-5 max-w-xl text-3xl font-bold tracking-tight sm:text-4xl leading-tight">
          Hidden WUBian — a quiet place to talk with a fellow WUBian.
        </h1>
        <p className="mx-auto mt-3.5 max-w-lg text-sm leading-relaxed sm:text-base hw-text-muted">
          Anonymous one-to-one text chat built exclusively for campus students. No account, no
          email, no phone number — just real conversation that vanishes when you leave.
        </p>

        <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            to={primaryHref}
            className="hw-btn-primary inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full px-7 py-3.5 text-sm font-bold no-underline sm:w-auto sm:text-base"
          >
            <MessageSquareText size={18} aria-hidden="true" />
            {primaryLabel}
            <ArrowRight size={17} aria-hidden="true" />
          </Link>

          <Link
            to="/about"
            className="hw-surface-muted inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border px-6 py-3 text-sm font-semibold no-underline transition-opacity hover:opacity-85 sm:w-auto"
            style={{ borderColor: 'var(--hw-glass-border)', color: 'var(--hw-text)' }}
          >
            <Lock size={15} aria-hidden="true" />
            About Hidden WUBian
          </Link>
        </div>

        <p className="mt-5 text-xs hw-text-muted">
          18+ campus students only · Answer one quick campus question to enter
        </p>
      </section>

      {/* Honest Bangla + English summary for visitors and search engines */}
      <section className="hw-glass rounded-3xl p-5 sm:p-6 space-y-3">
        <h2 className="text-base font-bold">What is Hidden WUBian?</h2>
        <p className="text-sm leading-relaxed hw-text-muted">
          <strong>Hidden WUBian</strong> connects two verified university students at a time for
          private, text-only conversation. Match randomly or pick up to three shared interests, with
          automatic fallback after 15 seconds. Normal chats are never saved to a database.
        </p>
        <p lang="bn" className="hw-surface-muted rounded-2xl p-4 text-sm leading-relaxed">
          <strong>Hidden WUBian (হিডেন উবিয়ান)</strong> হলো বিশ্ববিদ্যালয়ের শিক্ষার্থীদের (১৮+)
          জন্য সম্পূর্ণ ফ্রি ও অ্যানোনিমাস ওয়ান-টু-ওয়ান টেক্সট চ্যাট প্ল্যাটফর্ম। কোনো ইমেইল, ফোন
          নম্বর বা অ্যাকাউন্ট ছাড়াই ক্যাম্পাসের আরেকজন শিক্ষার্থীর সাথে নিরাপদে কথা বলুন।
        </p>
      </section>

      {/* Compact glass highlight tiles */}
      <section className="grid gap-3.5 sm:grid-cols-3">
        <article className="hw-glass rounded-3xl p-5">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-accent)' }}
          >
            <ShieldCheck size={20} aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-sm font-bold">Zero Accounts</h2>
          <p className="mt-1 text-xs leading-relaxed hw-text-muted">
            Random HttpOnly cookie per browser. Never asks for your name, student ID, email, or
            phone.
          </p>
        </article>

        <article className="hw-glass rounded-3xl p-5">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-accent)' }}
          >
            <Sparkles size={20} aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-sm font-bold">Interests or Random</h2>
          <p className="mt-1 text-xs leading-relaxed hw-text-muted">
            Add up to 3 interests or jump right into random chat with automatic 15-second fallback.
          </p>
        </article>

        <article className="hw-glass rounded-3xl p-5">
          <span
            className="hw-surface-muted inline-flex h-10 w-10 items-center justify-center rounded-2xl"
            style={{ color: 'var(--hw-accent)' }}
          >
            <Users size={20} aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-sm font-bold">Earned Friends</h2>
          <p className="mt-1 text-xs leading-relaxed hw-text-muted">
            Exchange 10 messages each to unlock Add Friend and reconnect whenever both are online.
          </p>
        </article>
      </section>
    </div>
  );
}
