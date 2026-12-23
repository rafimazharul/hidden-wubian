import { Link } from 'react-router-dom';
import { HelpCircle, MessageSquarePlus, ShieldCheck } from 'lucide-react';

const FAQ_ITEMS = [
  {
    q: 'What is Hidden WUBian?',
    a: 'Hidden WUBian is a free, anonymous 1-to-1 text chat platform made exclusively for university campus students. You can talk with a fellow student randomly or match by up to 5 optional departments/interests, without creating an account or sharing your name, email, or phone number.',
  },
  {
    q: 'Why do I need to answer 2 campus questions to enter?',
    a: 'The quick campus gate helps keep the platform limited to real university students without asking for your student ID, email, or personal details. Only a salted hash of the answers is stored on the server.',
  },
  {
    q: 'Are my chats saved? Can admins read my messages?',
    a: 'No. Live chats exist in temporary server memory only and are never saved to a database. Admins cannot view unreported conversations. Only when someone submits a Report are the last 20 text messages saved for safety review, and that evidence is automatically deleted after 30 days.',
  },
  {
    q: 'How does Push-to-Talk Voice (Walkie-Talkie) work? Is audio recorded?',
    a: 'Voice is completely optional and requires fresh agreement from both users in every chat. Only one person can speak at a time (up to 60 seconds per turn), and either user can mute or stop voice anytime. No audio is ever recorded or stored anywhere. If a chat is reported while voice is active, voice stops immediately and only text evidence plus a note that voice was active is saved.',
  },
  {
    q: 'How do Friends and on-device chat saving work?',
    a: 'After both people send at least 5 real text messages in the same random chat, Add Friend unlocks. Once both agree, you can give your friend a private nickname (one time) and chat again whenever both are online. Stranger chats are never saved on your device; for friends, you are asked whether to save chat history on your device only (clearing browser data deletes it, and unfriending or blocking deletes it immediately).',
  },
  {
    q: 'Can I edit, reply to, or react to messages?',
    a: 'Yes! Swipe any message sideways to reply (or hover on desktop), tap a message to react with an emoji, and tap your own message (or click the pencil icon on desktop) to edit a typo in real time.',
  },
  {
    q: 'What happens if I clear browser data or use Incognito mode?',
    a: 'Because there are no accounts, your anonymous ID lives in a secure browser cookie. Clearing cookies, using private/incognito mode, or switching devices creates a brand-new identity, so previous friendships and blocks do not carry over.',
  },
  {
    q: 'What are the community guidelines and how do Report & Block work?',
    a: 'Be respectful to fellow students. Harassment, hate speech, sexual content, threats, spam, and abusive language in Bangla, English, or Banglish are blocked by our moderation filter and can lead to temporary restrictions or bans. Never share personal phone numbers, addresses, or passwords. Use Block to end a chat immediately and prevent future matching, or Report to alert the admin.',
  },
];

export function FaqPage() {
  return (
    <article className="hw-glass mx-auto max-w-2xl rounded-[28px] p-6 sm:p-8 space-y-6">
      <header className="flex items-start gap-3">
        <span
          className="hw-surface-muted inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
          style={{ color: 'var(--hw-accent)' }}
        >
          <HelpCircle size={22} aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">FAQ & Help</h1>
          <p className="mt-1 text-sm hw-text-muted">
            Common questions, safety guidelines, and tips for using Hidden WUBian.
          </p>
        </div>
      </header>

      <div className="space-y-3">
        {FAQ_ITEMS.map((item, idx) => (
          <details
            key={idx}
            open={idx === 0}
            className="hw-surface-muted group rounded-2xl px-4 py-3.5"
          >
            <summary className="cursor-pointer list-none text-sm font-bold leading-snug flex items-center justify-between gap-2">
              <span>{item.q}</span>
              <span className="shrink-0 text-xs font-semibold hw-text-muted group-open:hidden">
                +
              </span>
              <span className="hidden shrink-0 text-xs font-semibold hw-text-muted group-open:inline">
                −
              </span>
            </summary>
            <p className="mt-2.5 text-sm leading-relaxed hw-text-muted">{item.a}</p>
          </details>
        ))}
      </div>

      <section className="hw-surface-muted flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-xs sm:text-sm">
          <ShieldCheck
            size={18}
            className="mt-0.5 shrink-0"
            style={{ color: 'var(--hw-accent)' }}
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">Have a bug to report or an idea to share?</p>
            <p className="text-xs hw-text-muted">
              Send anonymous feedback directly to the Hidden WUBian admin dashboard, or read our{' '}
              <Link to="/privacy" className="underline" style={{ color: 'var(--hw-accent)' }}>
                Privacy Policy
              </Link>
              .
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('hw:open-feedback'))}
          className="hw-btn-primary inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
        >
          <MessageSquarePlus size={14} aria-hidden="true" />
          Send Feedback
        </button>
      </section>
    </article>
  );
}
