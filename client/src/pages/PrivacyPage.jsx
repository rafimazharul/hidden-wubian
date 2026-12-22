export function PrivacyPage() {
  return (
    <article className="hw-glass mx-auto max-w-2xl rounded-[28px] p-6 sm:p-8 space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="mt-1 text-sm hw-text-muted">
          Short, plain-language summary of how Hidden WUBian protects your anonymity.
        </p>
      </div>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold">1. What We Do Not Collect</h2>
        <p>
          We never ask for your real name, university ID, email address, phone number, or social
          media profiles. There are no user accounts or passwords for students.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold">2. Anonymous Browser Identity & Trade-Off</h2>
        <p>
          Your browser receives a random anonymous ID stored in a secure <code>HttpOnly</code>{' '}
          cookie. Because there are no accounts:
        </p>
        <p className="hw-surface-muted rounded-2xl p-4 text-sm">
          <strong>Important Privacy Trade-Off:</strong> Clearing browser data/cookies, using private
          or incognito mode, or switching to another device/browser creates a brand-new anonymous
          identity. Your previous friendships and block list will <strong>not</strong> carry over,
          which means someone you previously blocked could be matched with you again under your new
          identity.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold">3. Chat Messages, On-Device History, Voice & Reports</h2>
        <p>
          <strong>No Server Chat History:</strong> Live chats stay in temporary server memory only
          and are never stored in our database. Only if a chat is reported are the last 20 text
          messages saved for admin safety review, and that evidence is automatically deleted after
          30 days. Admins cannot read unreported chats.
        </p>
        <p className="hw-surface-muted rounded-2xl p-4 text-sm">
          <strong>On-Device Friend Chat History (Opt-In Only):</strong> Chats are saved only on this
          device. Clearing browser data deletes them. Stranger chats are never saved. Only after two
          users become friends are you asked in a popup whether you want to save chats with that
          friend on this device — if you decline, nothing is saved. You can toggle saving, delete a
          friend&apos;s chat, or clear all saved friend chats anytime from the settings icon next to
          a friend&apos;s name, and unfriending or blocking automatically deletes their local chat.
        </p>
        <p>
          <strong>Optional Push-to-Talk Voice:</strong> Walkie-talkie voice starts only after both
          participants agree in that specific chat and runs peer-to-peer using WebRTC.{' '}
          <strong>We never record, save, or store any audio</strong> (neither on our servers nor on
          your device). If a user reports a chat where voice was used, voice stops immediately and
          only the last 20 text messages plus a plain note that voice was active are stored (never
          audio).
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold">4. Aggregate Analytics</h2>
        <p>
          We keep compact daily, weekly, and monthly totals (such as approximate unique visitors
          counted by anonymous cookie ID and total chats started) instead of raw browsing logs.
        </p>
      </section>
    </article>
  );
}
