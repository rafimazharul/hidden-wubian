import { AnonUser } from '../models/index.js';
import { getDatabaseState } from '../db/connect.js';
import {
  generateAnonId,
  readAnonIdFromRequest,
  setAnonCookie,
} from '../utils/cookies.js';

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
      anonId = anonId || generateAnonId();
      user = await AnonUser.findOneAndUpdate(
        { anonId },
        { $setOnInsert: { anonId, lastSeenAt: new Date() } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
      ).lean();
      setAnonCookie(res, anonId);
    }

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
      error: 'Please complete campus verification and 18+ confirmation first.',
      requiresGate: true,
    });
  }
  return next();
}
