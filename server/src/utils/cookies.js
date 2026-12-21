import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import { env } from '../config/env.js';

export const ANON_COOKIE_NAME = 'hw_anon_id';
const ANON_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function generateAnonId() {
  return crypto.randomBytes(18).toString('base64url');
}

export function isValidAnonId(value) {
  return typeof value === 'string' && ANON_ID_PATTERN.test(value);
}

export function setAnonCookie(res, anonId) {
  res.cookie(ANON_COOKIE_NAME, anonId, {
    httpOnly: true,
    signed: true,
    sameSite: 'lax',
    secure: env.isProd,
    maxAge: 365 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function readAnonIdFromRequest(req) {
  const value = req.signedCookies?.[ANON_COOKIE_NAME];
  return isValidAnonId(value) ? value : null;
}

export function parseCookieHeader(header) {
  const result = {};
  if (!header || typeof header !== 'string') return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function readSignedAnonIdFromCookieHeader(cookieHeader, secret = env.cookieSecret) {
  const parsed = parseCookieHeader(cookieHeader);
  const raw = parsed[ANON_COOKIE_NAME];
  if (!raw) return null;
  const unsigned = cookieParser.signedCookie(raw, secret);
  if (!unsigned || unsigned === raw) return null;
  return isValidAnonId(unsigned) ? unsigned : null;
}
