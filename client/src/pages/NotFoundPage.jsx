import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Home, MessageSquareText, Shuffle, Compass } from 'lucide-react';

const CAMPUS_THOUGHTS = [
  'Sometimes the best campus talk is with a fellow student who does not ask about your CGPA.',
  'Canteen-er cha ar adda always hits harder than an 8:30 AM lecture.',
  'Assignment deadline 11:59 PM officially means starting at 11:12 PM.',
  'You are not lost — you just discovered the secret empty classroom on the top floor.',
  'Exam-er ager raat-e shob syllabus hothat interesting lagte shuru kore.',
  'Every great friendship on campus started with a random "Hello, kon department?"',
  'Group project math: 1 person writes, 1 formats, 3 say "bhai PDF kore dao".',
  'No map needed here — head back to the chat lobby and meet a fellow WUBian.',
];

export function NotFoundPage() {
  const [thoughtIndex, setThoughtIndex] = useState(0);

  function handleNextThought() {
    setThoughtIndex((prev) => (prev + 1) % CAMPUS_THOUGHTS.length);
  }

  return (
    <div className="mx-auto max-w-xl">
      <section className="hw-glass rounded-[28px] px-6 py-9 text-center sm:px-10 sm:py-12 space-y-6">
        {/* Playful lightweight CSS/SVG compass-lantern emblem */}
        <div className="mx-auto flex flex-col items-center gap-3">
          <div className="hw-surface-muted relative flex h-20 w-20 items-center justify-center rounded-3xl border" style={{ borderColor: 'var(--hw-glass-border)' }}>
            <Compass size={38} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
            <span
              aria-hidden="true"
              className="absolute -top-2 -right-2 rounded-full px-2 py-0.5 text-[11px] font-extrabold"
              style={{
                backgroundColor: 'var(--hw-accent)',
                color: 'var(--hw-accent-contrast)',
              }}
            >
              404
            </span>
          </div>

          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            This campus hallway doesn&apos;t exist.
          </h1>
          <p className="max-w-md text-sm leading-relaxed hw-text-muted">
            Even our anonymous lantern couldn&apos;t find the page you were looking for. The link
            may be mistyped or moved.
          </p>
          <p lang="bn" className="max-w-md text-xs leading-relaxed hw-text-muted">
            এই পেজটি খুঁজে পাওয়া যায়নি—হয়তো লিংকটি ভুল, অথবা আপনি ভুল করিডোরে চলে এসেছেন!
          </p>
        </div>

        {/* Interactive campus thought card */}
        <div className="hw-surface-muted rounded-2xl p-4 text-left space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hw-accent)' }}>
              Campus Thought #{thoughtIndex + 1}
            </span>
            <button
              type="button"
              onClick={handleNextThought}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-80"
              style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
            >
              <Shuffle size={12} aria-hidden="true" />
              Shuffle
            </button>
          </div>
          <p className="text-sm leading-relaxed">&ldquo;{CAMPUS_THOUGHTS[thoughtIndex]}&rdquo;</p>
        </div>

        <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            to="/"
            className="hw-btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold no-underline sm:w-auto"
          >
            <Home size={16} aria-hidden="true" />
            Back to Home
          </Link>
          <Link
            to="/chat"
            className="hw-surface-muted inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border px-6 py-3 text-sm font-semibold no-underline transition-opacity hover:opacity-85 sm:w-auto"
            style={{ borderColor: 'var(--hw-glass-border)', color: 'var(--hw-text)' }}
          >
            <MessageSquareText size={16} aria-hidden="true" />
            Start Anonymous Chat
          </Link>
        </div>
      </section>
    </div>
  );
}
