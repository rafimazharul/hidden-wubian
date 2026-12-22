import { AnonUser } from '../models/index.js';
import { getDatabaseState } from '../db/connect.js';
import { setCachedUserStatus } from '../services/cacheService.js';
import { getClientIp } from '../utils/clientIp.js';
import {
  generateAnonId,
  readAnonIdFromRequest,
  setAnonCookie,
} from '../utils/cookies.js';

const NEW_IDENTITY_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_MAX_NEW_IDENTITIES_PER_IP = 30;
const MAX_TRACKED_IPS = 5000;

// ip -> { count, resetAt }
const newIdentityBuckets = new Map();

export function resetNewIdentityRateLimit() {
  newIdentityBuckets.clear();
}

function checkNewIdentityRateLimit(ip, maxPerWindow = DEFAULT_MAX_NEW_IDENTITIES_PER_IP) {
  const now = Date.now();
  const key = ip || 'unknown';
  let entry = newIdentityBuckets.get(key);

  if (!entry || entry.resetAt <= now) {
    if (newIdentityBuckets.size >= MAX_TRACKED_IPS) {
      // Evict expired entries first, then oldest entry
      for (const [k, v] of newIdentityBuckets.entries()) {
        if (v.resetAt <= now) newIdentityBuckets.delete(k);
      }
      if (newIdentityBuckets.size >= MAX_TRACKED_IPS) {
        const oldestKey = newIdentityBuckets.keys().next().value;
        if (oldestKey !== undefined) newIdentityBuckets.delete(oldestKey);
      }
    }
    entry = { count: 1, resetAt: now + NEW_IDENTITY_WINDOW_MS };
    newIdentityBuckets.set(key, entry);
    return { allowed: true };
  }

  if (entry.count >= maxPerWindow) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }

  entry.count += 1;
  return { allowed: true };
}

export async function ensureAnonIdentity(req, res, next) {
  try {
    if (!getDatabaseState().connected) {
      return res.status(503).json({ error: 'Database unavailable. Please try again shortly.' });
    }

    let anonId = readAnonIdFromRequest(req);
    let user = null;

    if (anonId) {
      user = await AnonUser.findOne({ anonId }).lean();
    }

    if (!anonId || !user) {
      // Protect MongoDB Atlas M0 512 MB storage from cookie-less AnonUser flooding
      const maxNew =
        typeof req.app?.get === 'function' && Number.isInteger(req.app.get('maxNewIdentitiesPerIp'))
          ? req.app.get('maxNewIdentitiesPerIp')
          : DEFAULT_MAX_NEW_IDENTITIES_PER_IP;
      const limitCheck = checkNewIdentityRateLimit(getClientIp(req), maxNew);
      if (!limitCheck.allowed) {
        res.set('Retry-After', String(limitCheck.retryAfterSeconds));
        return res.status(429).json({
          error: 'Too many new anonymous sessions from this network. Please wait a few minutes.',
        });
      }

      anonId = anonId || generateAnonId();
      user = await AnonUser.findOneAndUpdate(
        { anonId },
        { $setOnInsert: { anonId, lastSeenAt: new Date() } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
      ).lean();
      setAnonCookie(res, anonId);
    }

    setCachedUserStatus(anonId, user);
    req.anonId = anonId;
    req.anonUser = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireGateVerified(req, res, next) {
  const user = req.anonUser;
  if (!user) {
    return res.status(401).json({ error: 'Anonymous session missing.' });
  }
  if (user.banned) {
    return res.status(403).json({
      error: 'Your anonymous session has been banned from Hidden WUBian.',
      banned: true,
    });
  }
  if (!user.gateVerified || !user.ageConfirmed) {
    return res.status(403).json({
      error: 'Please complete campus verification first.',
      requiresGate: true,
    });
  }
  return next();
}
