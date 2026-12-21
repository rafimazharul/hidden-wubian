import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

export const ADMIN_COOKIE_NAME = 'hw_admin_session';
export const ADMIN_SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class AdminAuthManager {
  constructor({
    adminEmail = env.adminEmail,
    adminPasswordHash = env.adminPasswordHash,
    sessionTtlMs = ADMIN_SESSION_TTL_MS,
    maxFailedLogins = MAX_FAILED_LOGINS,
    lockoutMs = LOCKOUT_DURATION_MS,
  } = {}) {
    this.adminEmail = String(adminEmail || '').trim().toLowerCase();
    this.adminPasswordHash = String(adminPasswordHash || '').trim();
    this.sessionTtlMs = sessionTtlMs;
    this.maxFailedLogins = maxFailedLogins;
    this.lockoutMs = lockoutMs;

    // sessionId -> { email, csrfToken, createdAt, expiresAt }
    this.sessions = new Map();
    // key (ip or 'global') -> { count, lockedUntil }
    this.failedAttempts = new Map();
  }

  isConfigured() {
    return Boolean(this.adminEmail && this.adminPasswordHash && this.adminPasswordHash.startsWith('$2'));
  }

  getLockoutStatus(ipKey = 'unknown') {
    const now = Date.now();
    for (const key of [ipKey, 'global']) {
      const record = this.failedAttempts.get(key);
      if (record && record.lockedUntil && record.lockedUntil > now) {
        return {
          locked: true,
          remainingSeconds: Math.ceil((record.lockedUntil - now) / 1000),
        };
      }
      if (record && record.lockedUntil && record.lockedUntil <= now) {
        this.failedAttempts.delete(key);
      }
    }
    return { locked: false, remainingSeconds: 0 };
  }

  recordFailure(ipKey = 'unknown') {
    const now = Date.now();
    for (const key of [ipKey, 'global']) {
      const existing = this.failedAttempts.get(key) || { count: 0, lockedUntil: null };
      const count = existing.count + 1;
      const lockedUntil = count >= this.maxFailedLogins ? now + this.lockoutMs : null;
      this.failedAttempts.set(key, { count, lockedUntil });
    }
  }

  clearFailures(ipKey = 'unknown') {
    this.failedAttempts.delete(ipKey);
    this.failedAttempts.delete('global');
  }

  async verifyCredentials(email, password, ipKey = 'unknown') {
    if (!this.isConfigured()) {
      return { ok: false, status: 503, error: 'Admin authentication is not configured on the server.' };
    }

    const lockout = this.getLockoutStatus(ipKey);
    if (lockout.locked) {
      const mins = Math.max(1, Math.ceil(lockout.remainingSeconds / 60));
      return {
        ok: false,
        status: 429,
        locked: true,
        error: `Too many failed login attempts. Account locked for ~${mins} minute(s).`,
      };
    }

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const emailMatches = timingSafeEqualStr(normalizedEmail, this.adminEmail);
    // Always run bcrypt.compare even when email mismatches to avoid timing side channels
    const passwordMatches = await bcrypt.compare(String(password || ''), this.adminPasswordHash);

    if (!emailMatches || !passwordMatches) {
      this.recordFailure(ipKey);
      const after = this.getLockoutStatus(ipKey);
      if (after.locked) {
        const mins = Math.max(1, Math.ceil(after.remainingSeconds / 60));
        return {
          ok: false,
          status: 429,
          locked: true,
          error: `Too many failed login attempts. Login locked for ~${mins} minute(s).`,
        };
      }
      return { ok: false, status: 401, error: 'Invalid credentials.' };
    }

    this.clearFailures(ipKey);
    const session = this.createSession(this.adminEmail);
    return { ok: true, session };
  }

  createSession(email) {
    this.pruneExpiredSessions();
    const id = crypto.randomBytes(32).toString('base64url');
    const csrfToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const session = {
      id,
      email,
      csrfToken,
      createdAt: now,
      expiresAt: now + this.sessionTtlMs,
    };
    this.sessions.set(id, session);
    return session;
  }

  getSession(sessionId) {
    if (!sessionId || typeof sessionId !== 'string') return null;
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(sessionId);
      return null;
    }
    return session;
  }

  destroySession(sessionId) {
    if (sessionId) this.sessions.delete(sessionId);
  }

  verifyCsrf(session, headerToken) {
    if (!session || !headerToken || typeof headerToken !== 'string') return false;
    return timingSafeEqualStr(session.csrfToken, headerToken.trim());
  }

  pruneExpiredSessions() {
    const now = Date.now();
    for (const [id, sess] of this.sessions.entries()) {
      if (sess.expiresAt <= now) {
        this.sessions.delete(id);
      }
    }
  }
}

export function setAdminCookie(res, sessionId, ttlMs = ADMIN_SESSION_TTL_MS) {
  res.cookie(ADMIN_COOKIE_NAME, sessionId, {
    httpOnly: true,
    signed: true,
    sameSite: 'strict',
    secure: env.isProd,
    maxAge: ttlMs,
    path: '/',
  });
}

export function clearAdminCookie(res) {
  res.clearCookie(ADMIN_COOKIE_NAME, {
    httpOnly: true,
    signed: true,
    sameSite: 'strict',
    secure: env.isProd,
    path: '/',
  });
}

export function createAdminMiddleware(authManager) {
  const requireAdminAuth = (req, res, next) => {
    const sessionId = req.signedCookies?.[ADMIN_COOKIE_NAME];
    const session = authManager.getSession(sessionId);
    if (!session) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }
    req.adminSession = session;
    return next();
  };

  const requireAdminCsrf = (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return next();
    }
    const token = req.get('x-csrf-token');
    if (!authManager.verifyCsrf(req.adminSession, token)) {
      return res.status(403).json({ error: 'Invalid or missing CSRF token.' });
    }
    return next();
  };

  return { requireAdminAuth, requireAdminCsrf };
}
