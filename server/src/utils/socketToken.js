import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { isValidAnonId } from './cookies.js';

export const SOCKET_TOKEN_TTL_SECONDS = 60;

/**
 * Mints a short-lived HMAC-SHA256 token so Socket.IO can authenticate directly
 * against Render while the HttpOnly anonymous cookie stays strictly first-party on Vercel.
 */
export function createSocketToken(
  anonId,
  { secret = env.cookieSecret, ttlSeconds = SOCKET_TOKEN_TTL_SECONDS } = {}
) {
  if (!isValidAnonId(anonId)) {
    throw new Error('Cannot issue socket token for invalid anonId.');
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const nonce = crypto.randomBytes(8).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ id: anonId, exp, n: nonce }), 'utf8').toString(
    'base64url'
  );
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySocketToken(token, { secret = env.cookieSecret } = {}) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || !isValidAnonId(parsed.id)) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed.id;
  } catch {
    return null;
  }
}
