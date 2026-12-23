import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { Feedback, FEEDBACK_CATEGORIES } from '../models/index.js';
import { ensureAnonIdentity } from '../middleware/anonIdentity.js';
import { getClientIp } from '../utils/clientIp.js';

const feedbackSchema = z.object({
  category: z.enum(FEEDBACK_CATEGORIES).optional().default('general'),
  message: z
    .string()
    .transform((v) => v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E]/g, '').trim())
    .refine((v) => v.length >= 3, 'Please write at least 3 characters.')
    .refine((v) => v.length <= 1000, 'Feedback must be 1000 characters or fewer.'),
  page: z.string().trim().max(80).optional().default(''),
});

export function createFeedbackRouter({ feedbackRateLimitMax = 5 } = {}) {
  const router = express.Router();

  const submitLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: feedbackRateLimitMax,
    keyGenerator: (req) => getClientIp(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many feedback submissions. Please try again later.' },
  });

  router.post('/', submitLimiter, ensureAnonIdentity, async (req, res, next) => {
    try {
      if (req.anonUser?.banned) {
        return res.status(403).json({ error: 'This browser session is banned.' });
      }

      const parsed = feedbackSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid feedback submission.',
        });
      }

      const doc = await Feedback.create({
        anonId: req.anonId,
        category: parsed.data.category,
        message: parsed.data.message,
        page: parsed.data.page,
        status: 'new',
      });

      return res.status(201).json({
        ok: true,
        id: String(doc._id),
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
