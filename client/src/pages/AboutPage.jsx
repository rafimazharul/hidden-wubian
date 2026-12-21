import { Link } from 'react-router-dom';
import { MessageSquareText, ShieldCheck, Users, Lock } from 'lucide-react';

export function AboutPage() {
  return (
    <article className="hw-glass mx-auto max-w-2xl rounded-[28px] p-6 sm:p-8 space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">About Hidden WUBian</h1>
        <p className="text-sm leading-relaxed hw-text-muted">
          An honest, lightweight anonymous 1-to-1 campus text chat made for university students.
        </p>
      </header>

      <section className="space-y-2.5 text-sm leading-relaxed">
        <h2 className="text-base font-bold">What is Hidden WUBian?</h2>
        <p>
          <strong>Hidden WUBian</strong> is a free, text-only one-to-one anonymous chat website
          designed specifically for university students (18+). Instead of public feeds, noisy group
          chats, or social media profiles, Hidden WUBian lets two fellow students have a calm,
          private conversation without sharing their real name, student ID, email, or phone number.
        </p>
        <p lang="bn" className="hw-surface-muted rounded-2xl p-4 leading-relaxed">
          <strong>হিডেন উবিয়ান (Hidden WUBian) কী?</strong> এটি বিশ্ববিদ্যালয়ের শিক্ষার্থীদের (১৮+)
          জন্য তৈরি একটি ফ্রি, সম্পূর্ণ অ্যানোনিমাস ওয়ান-টু-ওয়ান টেক্সট চ্যাট ওয়েবসাইট। এখানে কোনো
          ইমেইল, ফোন নম্বর বা অ্যাকাউন্ট খুলতে হয় না—একটি সহজ ক্যাম্পাস প্রশ্নের উত্তর দিয়েই অন্য
          একজন শিক্ষার্থীর সাথে নিরাপদে ও শান্ত পরিবেশে কথা বলা যায়।
        </p>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="hw-surface-muted rounded-2xl p-4 space-y-1.5">
          <ShieldCheck size={18} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
          <h3 className="text-sm font-bold">Privacy First</h3>
          <p className="text-xs leading-relaxed hw-text-muted">
            Random HttpOnly browser cookie. Normal random and friend chats are kept in server memory
            only and never saved to a database.
          </p>
        </div>

        <div className="hw-surface-muted rounded-2xl p-4 space-y-1.5">
          <Users size={18} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
          <h3 className="text-sm font-bold">Earned Friends</h3>
          <p className="text-xs leading-relaxed hw-text-muted">
            Add Friend unlocks only after both people send at least 10 real messages in the same
            chat and both agree to connect.
          </p>
        </div>

        <div className="hw-surface-muted rounded-2xl p-4 space-y-1.5">
          <Lock size={18} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
          <h3 className="text-sm font-bold">Campus Safety</h3>
          <p className="text-xs leading-relaxed hw-text-muted">
            Automated Bangla, English, and Banglish moderation filtering, one-tap Block, and
            30-day auto-expiring Report evidence.
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Link
          to="/gate"
          className="hw-btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold no-underline"
        >
          <MessageSquareText size={16} aria-hidden="true" />
          Start Anonymous Chat
        </Link>
        <Link
          to="/rules"
          className="hw-surface-muted inline-flex min-h-11 items-center rounded-full border px-5 py-2.5 text-sm font-semibold no-underline"
          style={{ borderColor: 'var(--hw-glass-border)', color: 'var(--hw-text)' }}
        >
          Community Rules
        </Link>
        <Link
          to="/privacy"
          className="hw-surface-muted inline-flex min-h-11 items-center rounded-full border px-5 py-2.5 text-sm font-semibold no-underline"
          style={{ borderColor: 'var(--hw-glass-border)', color: 'var(--hw-text)' }}
        >
          Privacy Policy
        </Link>
      </div>
    </article>
  );
}
