import { env } from '../config/env.js';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const VERIFY_TIMEOUT_MS = 6000;

/**
 * Verifies a Cloudflare Turnstile token on the server.
 * - If no secret key is configured, verification is skipped (feature is optional / off).
 * - Tokens are single-use and expire after 5 minutes (enforced by Cloudflare).
 * - Fails closed if Cloudflare cannot be reached, so bots cannot bypass by timing out.
 */
export async function verifyTurnstileToken(
  token,
  { secret = env.turnstileSecretKey, remoteIp = '', fetchImpl = globalThis.fetch } = {}
) {
  if (!secret) {
    return { ok: true, skipped: true };
  }

  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken || cleanToken.length > 2048) {
    return { ok: false, error: 'Please complete the human verification check.' };
  }

  try {
    const body = new URLSearchParams({ secret, response: cleanToken });
    if (remoteIp && remoteIp !== 'unknown') body.set('remoteip', remoteIp);

    const res = await fetchImpl(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));

    if (data?.success === true) {
      return { ok: true };
    }
    return {
      ok: false,
      error: 'Human verification failed or expired. Please try again.',
    };
  } catch (err) {
    console.error(`[TURNSTILE] Verification request failed: ${err?.name || 'Error'}`);
    return {
      ok: false,
      error: 'Could not complete human verification right now. Please try again.',
    };
  }
}
