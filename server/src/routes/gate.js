import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AnonUser, SiteConfig, verifyCampusAnswer } from '../models/index.js';
import { ensureAnonIdentity } from '../middleware/anonIdentity.js';
import { getCachedSiteConfig, setCachedUserStatus } from '../services/cacheService.js';
import { recordPageVisit } from '../services/statsService.js';
import { getClientIp } from '../utils/clientIp.js';
import { createSocketToken, SOCKET_TOKEN_TTL_SECONDS } from '../utils/socketToken.js';

const verifySchema = z.object({
  answer: z.string().trim().min(1, 'Please enter an answer.').max(120, 'Answer is too long.'),
  isAdult: z.literal(true, {
    error: 'You must confirm that you are 18 years or older.',
  }),
});

export function createGateRouter({ gateRateLimitMax = 8 } = {}) {
  const router = express.Router();

  const verifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: gateRateLimitMax,
    keyGenerator: (req) => getClientIp(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
      error: 'Too many wrong attempts. Please wait 15 minutes and try again.',
    },
  });

  const socketTokenLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    keyGenerator: (req) => getClientIp(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many reconnect token requests. Please wait a moment.' },
  });

  // Returns current anonymous session gate status + campus question (cached 60s; never leaks answer hash)
  router.get('/status', ensureAnonIdentity, async (req, res, next) => {
    try {
      const config = await getCachedSiteConfig();

      // Record aggregate visit cleanly in background, reusing req.anonUser to avoid a duplicate DB read
      void recordPageVisit(req.anonId, {
        isNewVisit: req.query.visit === '1',
        existingUser: req.anonUser,
      });

      const user = req.anonUser;
      const now = Date.now();
      const restrictedUntil =
        user.restrictedUntil && new Date(user.restrictedUntil).getTime() > now
          ? user.restrictedUntil
          : null;

      return res.json({
        gateVerified: Boolean(user.gateVerified && user.ageConfirmed),
        ageConfirmed: Boolean(user.ageConfirmed),
        banned: Boolean(user.banned),
        banReason: user.banned ? user.banReason || 'Community rules violation' : '',
        restrictedUntil,
        maintenanceMode: Boolean(config?.maintenanceMode),
        maintenanceMessage: config?.maintenanceMessage || '',
        announcement: config?.announcement || '',
        voiceEnabled: config?.voiceEnabled !== false,
        campusQuestion: config?.campusQuestion || 'What is the short name of our university?',
      });
    } catch (err) {
      return next(err);
    }
  });

  // Verifies campus answer against stored bcrypt hash and confirms 18+
  router.post('/verify', ensureAnonIdentity, verifyLimiter, async (req, res, next) => {
    try {
      if (req.anonUser.banned) {
        return res.status(403).json({
          error: 'This browser session is banned from accessing Hidden WUBian.',
          banned: true,
        });
      }

      const parsed = verifySchema.safeParse(req.body);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0]?.message || 'Invalid verification input.';
        return res.status(400).json({ error: firstIssue });
      }

      const config = await SiteConfig.findById('global')
        .select('campusAnswerHash maintenanceMode maintenanceMessage')
        .lean();

      if (!config) {
        return res.status(503).json({ error: 'Campus gate is not configured yet.' });
      }

      if (config.maintenanceMode) {
        return res.status(503).json({
          error: config.maintenanceMessage || 'Hidden WUBian is currently under maintenance.',
          maintenanceMode: true,
        });
      }

      const isCorrect = await verifyCampusAnswer(parsed.data.answer, config.campusAnswerHash);
      if (!isCorrect) {
        return res.status(403).json({
          error: 'Incorrect campus answer. Please try again.',
        });
      }

      await AnonUser.updateOne(
        { anonId: req.anonId },
        {
          $set: {
            gateVerified: true,
            ageConfirmed: true,
            gateVerifiedAt: new Date(),
            lastSeenAt: new Date(),
          },
        }
      );

      setCachedUserStatus(req.anonId, {
        gateVerified: true,
        ageConfirmed: true,
        banned: false,
      });

      return res.json({ verified: true });
    } catch (err) {
      return next(err);
    }
  });

  // Short-lived signed token for direct Socket.IO auth to Render while cookies stay first-party on Vercel
  router.get('/socket-token', socketTokenLimiter, ensureAnonIdentity, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const token = createSocketToken(req.anonId);
    return res.json({
      token,
      expiresInSeconds: SOCKET_TOKEN_TTL_SECONDS,
    });
  });

  return router;
}
