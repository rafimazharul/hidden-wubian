import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  Block,
  DailyStats,
  EVIDENCE_RETENTION_DAYS,
  Friendship,
  Report,
  REPORT_REASONS,
  ReportEvidence,
} from '../models/index.js';
import { ensureAnonIdentity, requireGateVerified } from '../middleware/anonIdentity.js';
import { invalidateBlockCachePair } from '../services/cacheService.js';
import { getClientIp } from '../utils/clientIp.js';
import { getDayKey } from '../utils/dateKey.js';
import { MAX_RECENT_MESSAGES } from '../socket/chatManager.js';

const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(500, 'Note must be 500 characters or less.').optional().default(''),
  alsoBlock: z.boolean().optional().default(false),
});

async function blockUserPair(blockerId, blockedId, chatManager) {
  await Block.updateOne(
    { blockerId, blockedId },
    { $setOnInsert: { blockerId, blockedId, createdAt: new Date() } },
    { upsert: true }
  );
  invalidateBlockCachePair(blockerId, blockedId);

  // Remove any friendship between the two users
  const { pairKey } = Friendship.makePair(blockerId, blockedId);
  const removed = await Friendship.deleteMany({ pairKey });

  let chatEnded = false;
  if (chatManager && chatManager.getPartnerOfActiveChat(blockerId) === blockedId) {
    chatManager.endChat(blockerId, 'blocked');
    chatEnded = true;
  }

  if (removed.deletedCount > 0 && chatManager) {
    chatManager.emitToUser(blockerId, 'friend:list_updated', {});
    chatManager.emitToUser(blockedId, 'friend:list_updated', {});
  }

  return { chatEnded };
}

export function createSafetyRouter({ getChatManager, reportRateLimitMax = 10 } = {}) {
  const router = express.Router();

  const reportLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: reportRateLimitMax,
    keyGenerator: (req) => getClientIp(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many reports submitted. Please try again later.' },
  });

  const blockLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    keyGenerator: (req) => getClientIp(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many block actions. Please wait a few minutes.' },
  });

  // One-tap block: ends current chat, removes friendship, prevents future rematching
  router.post(
    '/block',
    blockLimiter,
    ensureAnonIdentity,
    requireGateVerified,
    async (req, res, next) => {
    try {
      const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
      const target = chatManager?.getReportableTarget(req.anonId);

      if (!target || !target.partnerId || target.partnerId === req.anonId) {
        return res.status(400).json({ error: 'No active or recent chat partner found to block.' });
      }

      const { chatEnded } = await blockUserPair(req.anonId, target.partnerId, chatManager);
      return res.json({
        ok: true,
        blocked: true,
        chatEnded,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Report: saves up to the last 20 in-memory messages with 30-day automatic TTL deletion
  router.post(
    '/report',
    ensureAnonIdentity,
    requireGateVerified,
    reportLimiter,
    async (req, res, next) => {
      try {
        const parsed = reportSchema.safeParse(req.body);
        if (!parsed.success) {
          const msg = parsed.error.issues[0]?.message || 'Invalid report details.';
          return res.status(400).json({ error: msg });
        }

        const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
        const target = chatManager?.getReportableTarget(req.anonId);

        if (!target || !target.partnerId || target.partnerId === req.anonId) {
          return res
            .status(400)
            .json({ error: 'No active or recent chat found to report.' });
        }

        const duplicate = await Report.exists({
          reporterId: req.anonId,
          chatSessionId: target.chatId,
        });
        if (duplicate) {
          return res.status(409).json({
            error: 'You have already reported this conversation.',
          });
        }

        const evidenceExpiresAt = new Date(
          Date.now() + EVIDENCE_RETENTION_DAYS * 24 * 60 * 60 * 1000
        );

        // Immediately stop any active push-to-talk voice session when a report is submitted
        chatManager?.stopVoiceForUser(req.anonId, 'reported');

        const voiceWasActive = Boolean(target.voiceWasActive);
        const voiceNotice = 'Voice was active during this chat (no audio recorded or stored).';
        let finalNote = parsed.data.note || '';
        if (voiceWasActive) {
          finalNote = finalNote
            ? `${finalNote} — ${voiceNotice}`.slice(0, 500)
            : voiceNotice;
        }

        const report = await Report.create({
          reporterId: req.anonId,
          reportedId: target.partnerId,
          chatType: target.chatType === 'friend' ? 'friend' : 'random',
          chatSessionId: target.chatId,
          reason: parsed.data.reason,
          note: finalNote,
          voiceWasActive,
          evidenceExpiresAt,
        });

        const evidenceMessages = (target.messages || [])
          .slice(-MAX_RECENT_MESSAGES)
          .map((m) => ({
            senderRole: m.senderId === req.anonId ? 'reporter' : 'reported',
            text: String(m.text || '').slice(0, 1000),
            sentAt: new Date(m.sentAt || Date.now()),
          }));

        await ReportEvidence.create({
          reportId: report._id,
          messages: evidenceMessages,
          expiresAt: evidenceExpiresAt,
        });

        void DailyStats.updateOne(
          { date: getDayKey() },
          { $inc: { reportsCreated: 1 } },
          { upsert: true }
        ).catch(() => {});

        let blocked = false;
        let chatEnded = false;
        if (parsed.data.alsoBlock) {
          const blockResult = await blockUserPair(req.anonId, target.partnerId, chatManager);
          blocked = true;
          chatEnded = blockResult.chatEnded;
        }

        return res.status(201).json({
          ok: true,
          reportId: String(report._id),
          evidenceCount: evidenceMessages.length,
          evidenceExpiresAt: evidenceExpiresAt.toISOString(),
          blocked,
          chatEnded,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
