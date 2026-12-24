import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AnonUser, SiteConfig, verifyCampusAnswer } from '../models/index.js';
import { ensureAnonIdentity } from '../middleware/anonIdentity.js';
import { getCachedSiteConfig, setCachedUserStatus } from '../services/cacheService.js';
import { recordPageVisit } from '../services/statsService.js';
import { getClientIp } from '../utils/clientIp.js';
import { createSocketToken, SOCKET_TOKEN_TTL_SECONDS } from '../utils/socketToken.js';
import { verifyTurnstileToken } from '../services/turnstileService.js';
import { env } from '../config/env.js';

const verifySchema = z.object({
  step: z.number().int().min(0).max(9).optional(),
  answer: z.string().trim().min(1, 'Please select or enter an answer.').max(120, 'Answer is too long.'),
  isAdult: z.boolean().optional(),
  turnstileToken: z.string().max(2048).optional(),
});

export function createGateRouter({
  gateRateLimitMax = 8,
  turnstileSecretKey = env.turnstileSecretKey,
} = {}) {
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

      const publicQuestions = Array.isArray(config?.campusQuestions)
        ? config.campusQuestions.map((q) => ({
            prompt: q.prompt,
            options: Array.isArray(q.options) ? q.options : [],
          }))
        : [];
      const totalQuestions = publicQuestions.length;
      const passedCount = user.gateVerified
        ? totalQuestions
        : Math.min(Math.max(0, Number(user.gatePassedCount || 0)), totalQuestions);

      return res.json({
        gateVerified: Boolean(user.gateVerified && user.ageConfirmed),
        ageConfirmed: Boolean(user.ageConfirmed),
        gatePassedCount: passedCount,
        gateTotalQuestions: totalQuestions,
        banned: Boolean(user.banned),
        banReason: user.banned ? user.banReason || 'Community rules violation' : '',
        restrictedUntil,
        maintenanceMode: Boolean(config?.maintenanceMode),
        maintenanceMessage: config?.maintenanceMessage || '',
        announcement: config?.announcement || '',
        voiceEnabled: config?.voiceEnabled !== false,
        campusQuestion:
          publicQuestions[0]?.prompt ||
          config?.campusQuestion ||
          'What is the short name of our university?',
        campusQuestions: publicQuestions,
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
        .select('campusAnswerHash campusQuestions maintenanceMode maintenanceMessage')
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

      const questions = Array.isArray(config.campusQuestions) ? config.campusQuestions : [];

      // Step-by-step MCQ verification mode (1 of 3 -> 2 of 3 -> 3 of 3 passed!)
      if (typeof parsed.data.step === 'number' && questions.length > 0) {
        const totalQuestions = questions.length;
        const currentPassed = Math.min(
          Math.max(0, Number(req.anonUser.gatePassedCount || 0)),
          totalQuestions
        );
        const expectedStep = Math.min(currentPassed, totalQuestions - 1);

        if (parsed.data.step !== expectedStep) {
          return res.status(400).json({
            error: `Please answer question ${expectedStep + 1} of ${totalQuestions} first.`,
            passedCount: currentPassed,
            totalQuestions,
          });
        }

        const isFinalStep = parsed.data.step === totalQuestions - 1;
        if (isFinalStep && parsed.data.isAdult !== true) {
          return res.status(400).json({
            error:
              'Please confirm that you are a university student and agree to the FAQ & Community Guidelines.',
          });
        }

        // Cloudflare Turnstile bot check on the final step (the step that grants chat access)
        if (isFinalStep) {
          const human = await verifyTurnstileToken(parsed.data.turnstileToken, {
            secret: turnstileSecretKey,
            remoteIp: getClientIp(req),
          });
          if (!human.ok) {
            return res.status(403).json({ error: human.error, turnstileFailed: true });
          }
        }

        const currentQuestion = questions[parsed.data.step];
        const isCorrect = await verifyCampusAnswer(parsed.data.answer, currentQuestion?.answerHash);
        if (!isCorrect) {
          return res.status(403).json({
            error: 'Incorrect answer. Please try again.',
            passedCount: currentPassed,
            totalQuestions,
          });
        }

        const nextPassed = parsed.data.step + 1;
        if (!isFinalStep) {
          await AnonUser.updateOne(
            { anonId: req.anonId },
            {
              $set: {
                gatePassedCount: nextPassed,
                lastSeenAt: new Date(),
              },
            }
          );
          return res.json({
            ok: true,
            stepPassed: true,
            verified: false,
            passedCount: nextPassed,
            totalQuestions,
            message: `${nextPassed} of ${totalQuestions} passed!`,
          });
        }

        await AnonUser.updateOne(
          { anonId: req.anonId },
          {
            $set: {
              gateVerified: true,
              ageConfirmed: true,
              gatePassedCount: totalQuestions,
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

        return res.json({
          ok: true,
          stepPassed: true,
          verified: true,
          passedCount: totalQuestions,
          totalQuestions,
          message: `${totalQuestions} of ${totalQuestions} passed!`,
        });
      }

      // Legacy single-question fallback
      if (parsed.data.isAdult !== true) {
        return res.status(400).json({
          error: 'You must confirm that you agree to the FAQ & Community Guidelines.',
        });
      }

      const legacyHuman = await verifyTurnstileToken(parsed.data.turnstileToken, {
        secret: turnstileSecretKey,
        remoteIp: getClientIp(req),
      });
      if (!legacyHuman.ok) {
        return res.status(403).json({ error: legacyHuman.error, turnstileFailed: true });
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
            gatePassedCount: questions.length || 1,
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
