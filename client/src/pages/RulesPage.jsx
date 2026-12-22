export function RulesPage() {
  return (
    <article className="hw-glass mx-auto max-w-2xl rounded-[28px] p-6 sm:p-8 space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Community Rules</h1>
        <p className="mt-1 text-sm hw-text-muted">
          Hidden WUBian is a respectful, text-only space for students of our university.
        </p>
      </div>

      <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed">
        <li>
          <strong>Campus Students Only:</strong> This platform is for university students who pass
          the campus verification question.
        </li>
        <li>
          <strong>Be Respectful:</strong> Harassment, hate speech, sexual harassment, threats, and
          abusive language in Bangla, English, or Banglish are strictly prohibited.
        </li>
        <li>
          <strong>Protect Your Identity:</strong> Never share personal phone numbers, home
          addresses, passwords, or private photos/links with strangers.
        </li>
        <li>
          <strong>No Spam or Scams:</strong> Repeated messages, commercial promotion, and malicious
          links trigger automated restrictions or permanent bans.
        </li>
        <li>
          <strong>Reporting & Evidence Retention:</strong> Normal chat messages are never saved to a
          database. However, when a user submits a <strong>Report</strong>, the last{' '}
          <strong>20 messages</strong> from that conversation are saved as moderation evidence and
          are <strong>automatically deleted after 30 days</strong>.
        </li>
        <li>
          <strong>Optional Push-to-Talk Voice (Never Recorded):</strong> Walkie-talkie voice is
          strictly opt-in and requires fresh consent from both people in every chat. Only one person
          can speak at a time (max 60 seconds per turn), and either person can mute or turn it off
          instantly. <strong>No audio is ever recorded or stored</strong> — if a chat is reported
          while voice was used, voice stops immediately and only the last 20 text messages plus a
          note that voice was active are saved.
        </li>
        <li>
          <strong>One-Tap Block:</strong> Blocking someone immediately stops voice (if active), ends
          the chat, removes any friendship, and prevents future matching on the current browser
          identity.
        </li>
      </ol>
    </article>
  );
}
