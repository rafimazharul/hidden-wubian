export const MAX_MESSAGE_LENGTH = 500;

// Strip null bytes, bidirectional override characters, and non-printable control chars (keep newline)
const UNSAFE_CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

export function sanitizeChatText(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Message must be text.' };
  }

  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE_CONTROL_CHARS, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length === 0) {
    return { ok: false, error: 'Cannot send an empty message.' };
  }

  if (cleaned.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `Message is too long (maximum ${MAX_MESSAGE_LENGTH} characters).`,
    };
  }

  return { ok: true, text: cleaned };
}

export function escapeHtml(input) {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
