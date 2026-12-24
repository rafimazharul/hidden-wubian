import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  AdminAuditLog,
  AnonUser,
  Block,
  DailyStats,
  Feedback,
  FEEDBACK_STATUSES,
  Friendship,
  PeriodStats,
  Report,
  ReportEvidence,
  SiteConfig,
  hashCampusAnswer,
} from '../models/index.js';
import { getDayKey, getIsoWeekKey } from '../utils/dateKey.js';
import { getClientIp } from '../utils/clientIp.js';
import {
  invalidateBlockCachePair,
  invalidateSiteConfigCache,
  invalidateUserStatusCache,
} from '../services/cacheService.js';
import { refreshModerationWords } from '../moderation/service.js';
import { verifyTurnstileToken } from '../services/turnstileService.js';
import { env } from '../config/env.js';
import {
  AdminAuthManager,
  clearAdminCookie,
  createAdminMiddleware,
  setAdminCookie,
} from '../middleware/adminAuth.js';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(160),
  password: z.string().min(1, 'Password is required.').max(200),
  turnstileToken: z.string().max(2048).optional(),
});

const resolveReportSchema = z.object({
  status: z.enum(['resolved', 'dismissed']),
  resolutionNote: z.string().trim().max(500).optional().default(''),
});

const banUserSchema = z.object({
  reason: z.string().trim().max(300).optional().default('Community rules violation'),
});

const campusQuestionItemInputSchema = z.object({
  prompt: z.string().trim().min(3, 'Question is too short.').max(240),
  options: z
    .array(z.string().trim().min(1, 'Option cannot be empty.').max(80))
    .length(4, 'Each question must have exactly 4 options.'),
  answer: z.string().trim().min(1).max(120).optional().or(z.literal('')),
});

const campusGateSchema = z.union([
  z.object({
    campusQuestions: z.array(campusQuestionItemInputSchema).min(1).max(5),
  }),
  z.object({
    campusQuestion: z.string().trim().min(5, 'Question is too short.').max(240),
    campusAnswer: z.string().trim().min(1).max(120).optional().or(z.literal('')),
  }),
]);

const maintenanceSchema = z.object({
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().max(300).optional().default(''),
});

const announcementSchema = z.object({
  announcement: z.string().trim().max(300),
});

const voiceConfigSchema = z.object({
  voiceEnabled: z.boolean(),
});

const feedbackStatusSchema = z.object({
  status: z.enum(FEEDBACK_STATUSES),
});

const moderationWordsSchema = z.object({
  en: z.array(z.string().trim().min(1).max(60)).max(500),
  bn: z.array(z.string().trim().min(1).max(60)).max(500),
  banglish: z.array(z.string().trim().min(1).max(60)).max(500),
});

async function writeAudit(action, targetId = '', details = '') {
  try {
    await AdminAuditLog.create({
      action,
      targetId: String(targetId || '').slice(0, 120),
      details: String(details || '').slice(0, 500),
    });
  } catch (err) {
    console.error(`[ADMIN] Audit write failed: ${err?.message}`);
  }
}

export function createAdminRouter({
  getChatManager,
  getFriendInviteManager,
  kickBannedUser,
  authManager: customAuthManager,
  loginRateLimitMax = 15,
  turnstileSecretKey = env.turnstileSecretKey,
} = {}) {
  const router = express.Router();
  const authManager = customAuthManager || new AdminAuthManager();
  const { requireAdminAuth, requireAdminCsrf } = createAdminMiddleware(authManager);

  // Pre-bcrypt IP rate limiter to prevent CPU-exhaustion floods on Render 0.1 vCPU
  const adminLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: loginRateLimitMax,
    keyGenerator: (req) => getClientIp(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'Too many login requests from this network. Please try again later.',
      locked: true,
    },
  });

  // Check current admin session (returns csrfToken only when authenticated)
  router.get('/me', (req, res) => {
    const sessionId = req.signedCookies?.hw_admin_session;
    const session = authManager.getSession(sessionId);
    if (!session) {
      return res.json({
        authenticated: false,
        configured: authManager.isConfigured(),
      });
    }
    return res.json({
      authenticated: true,
      email: session.email,
      csrfToken: session.csrfToken,
      expiresAt: new Date(session.expiresAt).toISOString(),
    });
  });

  // Single-admin login (pre-bcrypt limiter + bcrypt hash check + per-IP 5-failure lockout + HttpOnly SameSite=Strict cookie)
  router.post('/login', adminLoginLimiter, async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login input.' });
      }

      const ipKey = getClientIp(req);

      // Cloudflare Turnstile bot check BEFORE any bcrypt work or lockout counting
      const human = await verifyTurnstileToken(parsed.data.turnstileToken, {
        secret: turnstileSecretKey,
        remoteIp: ipKey,
      });
      if (!human.ok) {
        return res.status(403).json({ error: human.error, turnstileFailed: true });
      }

      const result = await authManager.verifyCredentials(
        parsed.data.email,
        parsed.data.password,
        ipKey
      );

      if (!result.ok) {
        return res.status(result.status || 401).json({
          error: result.error,
          locked: Boolean(result.locked),
        });
      }

      setAdminCookie(res, result.session.id, authManager.sessionTtlMs);
      void writeAudit('ADMIN_LOGIN', '', 'Admin signed in');

      return res.json({
        authenticated: true,
        email: result.session.email,
        csrfToken: result.session.csrfToken,
        expiresAt: new Date(result.session.expiresAt).toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  });

  // Everything below requires valid admin session + CSRF token on mutations
  router.use(requireAdminAuth);
  router.use(requireAdminCsrf);

  router.post('/logout', (req, res) => {
    authManager.destroySession(req.adminSession.id);
    clearAdminCookie(res);
    void writeAudit('ADMIN_LOGOUT', '', 'Admin signed out');
    return res.json({ ok: true });
  });

  // Overview stats + site config (NEVER returns campusAnswerHash or unreported chat messages)
  router.get('/overview', async (_req, res, next) => {
    try {
      const todayKey = getDayKey();
      const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
      const live = chatManager
        ? chatManager.getMetrics()
        : { onlineUsers: 0, waitingUsers: 0, activeChats: 0 };

      const [
        todayStats,
        totalChatsAgg,
        totalFriendships,
        openReports,
        totalReports,
        bannedUsersCount,
        restrictedUsersCount,
        blocksCount,
        newFeedbackCount,
        totalFeedbackCount,
        siteConfig,
      ] = await Promise.all([
        DailyStats.findOne({ date: todayKey }).lean(),
        DailyStats.aggregate([
          {
            $group: {
              _id: null,
              totalChats: { $sum: '$chatsStarted' },
              randomChats: { $sum: '$randomChats' },
              friendChats: { $sum: '$friendChats' },
            },
          },
        ]),
        Friendship.countDocuments({ status: 'accepted' }),
        Report.countDocuments({ status: 'open' }),
        Report.countDocuments({}),
        AnonUser.countDocuments({ banned: true }),
        AnonUser.countDocuments({ banned: { $ne: true }, restrictedUntil: { $gt: new Date() } }),
        Block.countDocuments({}),
        Feedback.countDocuments({ status: 'new' }),
        Feedback.countDocuments({}),
        SiteConfig.findById('global')
          .select(
            'campusQuestion campusQuestions.prompt campusQuestions.options maintenanceMode maintenanceMessage announcement voiceEnabled blockedWords -_id'
          )
          .lean(),
      ]);

      return res.json({
        live,
        chatsToday: todayStats?.chatsStarted || 0,
        chatsTotal: totalChatsAgg[0]?.totalChats || 0,
        randomChatsTotal: totalChatsAgg[0]?.randomChats || 0,
        friendChatsTotal: totalChatsAgg[0]?.friendChats || 0,
        friendshipsTotal: totalFriendships,
        openReports,
        totalReports,
        bannedUsersCount,
        restrictedUsersCount,
        blocksCount,
        newFeedbackCount,
        totalFeedbackCount,
        config: {
          campusQuestion: siteConfig?.campusQuestion || '',
          campusQuestions: Array.isArray(siteConfig?.campusQuestions)
            ? siteConfig.campusQuestions.map((q) => ({
                prompt: q.prompt,
                options: Array.isArray(q.options) ? q.options : [],
              }))
            : [],
          maintenanceMode: Boolean(siteConfig?.maintenanceMode),
          maintenanceMessage: siteConfig?.maintenanceMessage || '',
          announcement: siteConfig?.announcement || '',
          voiceEnabled: siteConfig?.voiceEnabled !== false,
          blockedWords: siteConfig?.blockedWords || { en: [], bn: [], banglish: [] },
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Traffic analytics (compact daily, weekly, monthly totals — approximate unique visitors by anonId)
  router.get('/analytics', async (_req, res, next) => {
    try {
      const [dailyDocs, weeklyDocs, monthlyDocs] = await Promise.all([
        DailyStats.find({})
          .sort({ date: -1 })
          .limit(30)
          .select('date visits uniqueVisitors pageViews newVisitors returningVisitors chatsStarted -_id')
          .lean(),
        PeriodStats.find({ periodType: 'week' })
          .sort({ periodKey: -1 })
          .limit(12)
          .select('periodKey visits uniqueVisitors pageViews newVisitors returningVisitors chatsStarted -_id')
          .lean(),
        PeriodStats.find({ periodType: 'month' })
          .sort({ periodKey: -1 })
          .limit(12)
          .select('periodKey visits uniqueVisitors pageViews newVisitors returningVisitors chatsStarted -_id')
          .lean(),
      ]);

      const daily = dailyDocs.reverse().map((d) => ({
        label: d.date,
        visits: d.visits || 0,
        uniqueVisitors: d.uniqueVisitors || 0,
        pageViews: d.pageViews || 0,
        newVisitors: d.newVisitors || 0,
        returningVisitors: d.returningVisitors || 0,
        chatsStarted: d.chatsStarted || 0,
      }));

      // Fallback chat totals from DailyStats for older PeriodStats rows created before chatsStarted was tracked there
      const dailyChatsByWeek = new Map();
      const dailyChatsByMonth = new Map();
      for (const d of daily) {
        const dt = new Date(`${d.label}T12:00:00+06:00`);
        const wk = getIsoWeekKey(dt);
        const mo = d.label.slice(0, 7);
        dailyChatsByWeek.set(wk, (dailyChatsByWeek.get(wk) || 0) + d.chatsStarted);
        dailyChatsByMonth.set(mo, (dailyChatsByMonth.get(mo) || 0) + d.chatsStarted);
      }

      const weekly = weeklyDocs.reverse().map((w) => {
        const label = w.periodKey.replace(/^week:/, '');
        return {
          label,
          visits: w.visits || 0,
          uniqueVisitors: w.uniqueVisitors || 0,
          pageViews: w.pageViews || 0,
          newVisitors: w.newVisitors || 0,
          returningVisitors: w.returningVisitors || 0,
          chatsStarted: Math.max(w.chatsStarted || 0, dailyChatsByWeek.get(label) || 0),
        };
      });

      const monthly = monthlyDocs.reverse().map((m) => {
        const label = m.periodKey.replace(/^month:/, '');
        return {
          label,
          visits: m.visits || 0,
          uniqueVisitors: m.uniqueVisitors || 0,
          pageViews: m.pageViews || 0,
          newVisitors: m.newVisitors || 0,
          returningVisitors: m.returningVisitors || 0,
          chatsStarted: Math.max(m.chatsStarted || 0, dailyChatsByMonth.get(label) || 0),
        };
      });

      return res.json({
        note: 'Unique visitors are approximate (counted per anonymous browser cookie ID).',
        daily,
        weekly,
        monthly,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Reports list (strictly reported chats only — no access to unreported chats)
  router.get('/reports', async (req, res, next) => {
    try {
      const statusFilter = String(req.query.status || 'all');
      const query = ['open', 'resolved', 'dismissed'].includes(statusFilter)
        ? { status: statusFilter }
        : {};

      const reports = await Report.find(query).sort({ createdAt: -1 }).limit(100).lean();
      const reportedIds = [...new Set(reports.map((r) => r.reportedId))];
      const bannedDocs = await AnonUser.find({ anonId: { $in: reportedIds }, banned: true })
        .select('anonId -_id')
        .lean();
      const bannedSet = new Set(bannedDocs.map((b) => b.anonId));

      return res.json({
        reports: reports.map((r) => ({
          id: String(r._id),
          reporterId: r.reporterId,
          reportedId: r.reportedId,
          reportedIsBanned: bannedSet.has(r.reportedId),
          chatType: r.chatType,
          reason: r.reason,
          note: r.note,
          voiceWasActive: Boolean(r.voiceWasActive),
          status: r.status,
          resolutionNote: r.resolutionNote || '',
          resolvedAt: r.resolvedAt,
          evidenceExpiresAt: r.evidenceExpiresAt,
          createdAt: r.createdAt,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  // View report evidence (only for a specific report; handles 30-day TTL expiration cleanly)
  router.get('/reports/:reportId/evidence', async (req, res, next) => {
    try {
      const { reportId } = req.params;
      if (!mongoose.isValidObjectId(reportId)) {
        return res.status(400).json({ error: 'Invalid report ID.' });
      }

      const report = await Report.findById(reportId).lean();
      if (!report) {
        return res.status(404).json({ error: 'Report not found.' });
      }

      const evidence = await ReportEvidence.findOne({ reportId: report._id }).lean();
      void writeAudit('VIEW_REPORT_EVIDENCE', String(report._id), `Viewed ${report.reason} report evidence`);

      if (!evidence) {
        return res.json({
          reportId: String(report._id),
          expired: true,
          messages: [],
          message: 'Report evidence has automatically expired and been deleted (30-day retention).',
        });
      }

      return res.json({
        reportId: String(report._id),
        expired: false,
        expiresAt: evidence.expiresAt,
        messages: evidence.messages || [],
      });
    } catch (err) {
      return next(err);
    }
  });

  // Resolve or dismiss a report
  router.post('/reports/:reportId/resolve', async (req, res, next) => {
    try {
      const { reportId } = req.params;
      if (!mongoose.isValidObjectId(reportId)) {
        return res.status(400).json({ error: 'Invalid report ID.' });
      }

      const parsed = resolveReportSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
      }

      const updated = await Report.findByIdAndUpdate(
        reportId,
        {
          $set: {
            status: parsed.data.status,
            resolutionNote: parsed.data.resolutionNote,
            resolvedAt: new Date(),
          },
        },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) {
        return res.status(404).json({ error: 'Report not found.' });
      }

      await writeAudit(
        'RESOLVE_REPORT',
        String(updated._id),
        `Marked ${parsed.data.status}${parsed.data.resolutionNote ? `: ${parsed.data.resolutionNote}` : ''}`
      );

      return res.json({ ok: true, status: updated.status });
    } catch (err) {
      return next(err);
    }
  });

  // List banned anonymous users
  router.get('/users/banned', async (_req, res, next) => {
    try {
      const users = await AnonUser.find({ banned: true })
        .sort({ bannedAt: -1, updatedAt: -1 })
        .limit(100)
        .select('anonId banReason bannedAt moderationStrikes lastSeenAt -_id')
        .lean();
      return res.json({ users });
    } catch (err) {
      return next(err);
    }
  });

  // List currently temporarily restricted anonymous users
  router.get('/users/restricted', async (_req, res, next) => {
    try {
      const now = new Date();
      const users = await AnonUser.find({
        banned: { $ne: true },
        restrictedUntil: { $gt: now },
      })
        .sort({ restrictedUntil: -1 })
        .limit(100)
        .select('anonId moderationStrikes restrictedUntil lastSeenAt -_id')
        .lean();
      return res.json({ users });
    } catch (err) {
      return next(err);
    }
  });

  // Lift a temporary moderation restriction early
  router.post('/users/:anonId/unrestrict', async (req, res, next) => {
    try {
      const anonId = String(req.params.anonId || '').trim();
      const updated = await AnonUser.findOneAndUpdate(
        { anonId },
        {
          $set: {
            restrictedUntil: null,
            moderationStrikes: 0,
          },
        },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) {
        return res.status(404).json({ error: 'Anonymous user not found.' });
      }

      invalidateUserStatusCache(anonId);

      const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
      if (chatManager) {
        const session = chatManager.getActiveSession(anonId);
        if (session) {
          const partnerId = chatManager.getPartnerId(session, anonId);
          chatManager.emitToUser(partnerId, 'chat:partner_unrestricted', {
            chatId: session.id,
          });
        }
      }

      await writeAudit('UNRESTRICT_USER', anonId, 'Lifted temporary restriction and reset strikes');
      return res.json({ ok: true, restricted: false, anonId });
    } catch (err) {
      return next(err);
    }
  });

  // Ban an anonymous user (ends any active chat & disconnects sockets immediately)
  router.post('/users/:anonId/ban', async (req, res, next) => {
    try {
      const anonId = String(req.params.anonId || '').trim();
      if (!anonId || anonId.length < 8 || anonId.length > 80) {
        return res.status(400).json({ error: 'Invalid anonymous user ID.' });
      }

      const parsed = banUserSchema.safeParse(req.body || {});
      const reason = parsed.success ? parsed.data.reason : 'Community rules violation';

      const updated = await AnonUser.findOneAndUpdate(
        { anonId },
        {
          $set: {
            banned: true,
            banReason: reason,
            bannedAt: new Date(),
          },
        },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) {
        return res.status(404).json({ error: 'Anonymous user not found.' });
      }

      invalidateUserStatusCache(anonId);

      const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
      const inviteManager =
        typeof getFriendInviteManager === 'function' ? getFriendInviteManager() : null;

      if (chatManager) {
        chatManager.leaveQueue(anonId);
        if (chatManager.userActiveChat.has(anonId)) {
          chatManager.endChat(anonId, 'ended');
        }
      }
      inviteManager?.cancelAllForUser(anonId, 'banned');
      if (typeof kickBannedUser === 'function') {
        kickBannedUser(anonId);
      }

      await writeAudit('BAN_USER', anonId, reason);
      return res.json({ ok: true, banned: true, anonId });
    } catch (err) {
      return next(err);
    }
  });

  // Unban an anonymous user
  router.post('/users/:anonId/unban', async (req, res, next) => {
    try {
      const anonId = String(req.params.anonId || '').trim();
      const updated = await AnonUser.findOneAndUpdate(
        { anonId },
        {
          $set: {
            banned: false,
            banReason: '',
            bannedAt: null,
            restrictedUntil: null,
            moderationStrikes: 0,
          },
        },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) {
        return res.status(404).json({ error: 'Anonymous user not found.' });
      }

      invalidateUserStatusCache(anonId);
      await writeAudit('UNBAN_USER', anonId, 'User unbanned and strikes reset');
      return res.json({ ok: true, banned: false, anonId });
    } catch (err) {
      return next(err);
    }
  });

  // List user-to-user blocks so admin can inspect and unblock pairs if needed
  router.get('/blocks', async (_req, res, next) => {
    try {
      const blocks = await Block.find({}).sort({ createdAt: -1 }).limit(100).lean();
      return res.json({
        blocks: blocks.map((b) => ({
          id: String(b._id),
          blockerId: b.blockerId,
          blockedId: b.blockedId,
          createdAt: b.createdAt,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  // Remove a user-to-user block so the two users can be matched again
  router.delete('/blocks/:blockId', async (req, res, next) => {
    try {
      const { blockId } = req.params;
      if (!mongoose.isValidObjectId(blockId)) {
        return res.status(400).json({ error: 'Invalid block ID.' });
      }

      const deleted = await Block.findByIdAndDelete(blockId).lean();
      if (!deleted) {
        return res.status(404).json({ error: 'Block record not found.' });
      }

      invalidateBlockCachePair(deleted.blockerId, deleted.blockedId);

      await writeAudit(
        'UNBLOCK_PAIR',
        String(deleted._id),
        `Removed block between ${deleted.blockerId} and ${deleted.blockedId}`
      );

      return res.json({ ok: true, removed: true, id: String(deleted._id) });
    } catch (err) {
      return next(err);
    }
  });

  // List user feedback submissions (newest first)
  router.get('/feedback', async (req, res, next) => {
    try {
      const statusFilter = String(req.query.status || 'all');
      const query = FEEDBACK_STATUSES.includes(statusFilter) ? { status: statusFilter } : {};
      const items = await Feedback.find(query).sort({ createdAt: -1 }).limit(100).lean();

      return res.json({
        feedback: items.map((f) => ({
          id: String(f._id),
          anonId: f.anonId,
          category: f.category,
          message: f.message,
          page: f.page || '',
          status: f.status,
          createdAt: f.createdAt,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  // Update feedback status (new / read / resolved)
  router.post('/feedback/:feedbackId/status', async (req, res, next) => {
    try {
      const { feedbackId } = req.params;
      if (!mongoose.isValidObjectId(feedbackId)) {
        return res.status(400).json({ error: 'Invalid feedback ID.' });
      }
      const parsed = feedbackStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid feedback status.' });
      }

      const updated = await Feedback.findByIdAndUpdate(
        feedbackId,
        { $set: { status: parsed.data.status } },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) {
        return res.status(404).json({ error: 'Feedback not found.' });
      }

      await writeAudit('UPDATE_FEEDBACK_STATUS', String(updated._id), `Marked ${updated.status}`);
      return res.json({ ok: true, id: String(updated._id), status: updated.status });
    } catch (err) {
      return next(err);
    }
  });

  // Delete a feedback entry
  router.delete('/feedback/:feedbackId', async (req, res, next) => {
    try {
      const { feedbackId } = req.params;
      if (!mongoose.isValidObjectId(feedbackId)) {
        return res.status(400).json({ error: 'Invalid feedback ID.' });
      }

      const deleted = await Feedback.findByIdAndDelete(feedbackId).lean();
      if (!deleted) {
        return res.status(404).json({ error: 'Feedback not found.' });
      }

      await writeAudit('DELETE_FEEDBACK', String(deleted._id), `Deleted ${deleted.category} feedback`);
      return res.json({ ok: true, deleted: true, id: String(deleted._id) });
    } catch (err) {
      return next(err);
    }
  });

  // Update campus gate questions & optional answers (stores ONLY bcrypt hashes)
  router.put('/config/campus-gate', async (req, res, next) => {
    try {
      const parsed = campusGateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campus gate config.' });
      }

      if ('campusQuestions' in parsed.data) {
        const existingCfg = await SiteConfig.findById('global').select('campusQuestions').lean();
        const existingList = Array.isArray(existingCfg?.campusQuestions)
          ? existingCfg.campusQuestions
          : [];

        const nextQuestions = [];
        let answersChanged = 0;

        for (let i = 0; i < parsed.data.campusQuestions.length; i += 1) {
          const item = parsed.data.campusQuestions[i];
          const newAnswer = (item.answer || '').trim();
          let answerHash = existingList[i]?.answerHash || '';

          if (newAnswer.length > 0) {
            answerHash = await hashCampusAnswer(newAnswer);
            answersChanged += 1;
          } else if (!answerHash) {
            return res.status(400).json({
              error: `Please provide a correct answer for question ${i + 1}.`,
            });
          }

          nextQuestions.push({
            prompt: item.prompt,
            options: item.options,
            answerHash,
          });
        }

        await SiteConfig.updateOne(
          { _id: 'global' },
          {
            $set: {
              campusQuestions: nextQuestions,
              campusQuestion: nextQuestions[0].prompt,
            },
          }
        );
        invalidateSiteConfigCache();
        await writeAudit(
          'UPDATE_CAMPUS_GATE',
          'global',
          `Updated ${nextQuestions.length} MCQ gate questions${answersChanged ? ` (${answersChanged} answer hash updated)` : ''}`
        );

        return res.json({
          ok: true,
          campusQuestions: nextQuestions.map((q) => ({ prompt: q.prompt, options: q.options })),
          answerChanged: answersChanged > 0,
        });
      }

      const updates = { campusQuestion: parsed.data.campusQuestion };
      let answerChanged = false;
      if (parsed.data.campusAnswer && parsed.data.campusAnswer.trim().length > 0) {
        updates.campusAnswerHash = await hashCampusAnswer(parsed.data.campusAnswer);
        answerChanged = true;
      }

      await SiteConfig.updateOne({ _id: 'global' }, { $set: updates });
      invalidateSiteConfigCache();
      await writeAudit(
        'UPDATE_CAMPUS_GATE',
        'global',
        `Updated question${answerChanged ? ' and answer hash' : ''}`
      );

      return res.json({ ok: true, campusQuestion: updates.campusQuestion, answerChanged });
    } catch (err) {
      return next(err);
    }
  });

  // Toggle maintenance mode
  router.put('/config/maintenance', async (req, res, next) => {
    try {
      const parsed = maintenanceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid maintenance config.' });
      }

      const updates = {
        maintenanceMode: parsed.data.maintenanceMode,
        ...(parsed.data.maintenanceMessage
          ? { maintenanceMessage: parsed.data.maintenanceMessage }
          : {}),
      };

      await SiteConfig.updateOne({ _id: 'global' }, { $set: updates });
      invalidateSiteConfigCache();
      await writeAudit(
        'UPDATE_MAINTENANCE',
        'global',
        `Maintenance mode ${parsed.data.maintenanceMode ? 'ENABLED' : 'DISABLED'}`
      );

      return res.json({ ok: true, ...updates });
    } catch (err) {
      return next(err);
    }
  });

  // Update homepage announcement
  router.put('/config/announcement', async (req, res, next) => {
    try {
      const parsed = announcementSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid announcement.' });
      }

      await SiteConfig.updateOne(
        { _id: 'global' },
        { $set: { announcement: parsed.data.announcement } }
      );
      invalidateSiteConfigCache();
      await writeAudit(
        'UPDATE_ANNOUNCEMENT',
        'global',
        parsed.data.announcement ? 'Updated homepage announcement' : 'Cleared homepage announcement'
      );

      return res.json({ ok: true, announcement: parsed.data.announcement });
    } catch (err) {
      return next(err);
    }
  });

  // Enable or disable optional push-to-talk voice chat site-wide
  router.put('/config/voice', async (req, res, next) => {
    try {
      const parsed = voiceConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid voice setting.' });
      }

      await SiteConfig.updateOne(
        { _id: 'global' },
        { $set: { voiceEnabled: parsed.data.voiceEnabled } }
      );
      invalidateSiteConfigCache();

      let stoppedActive = 0;
      if (!parsed.data.voiceEnabled) {
        const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
        if (chatManager) {
          stoppedActive = chatManager.disableVoiceAcrossAllChats();
        }
      }

      await writeAudit(
        'UPDATE_VOICE_CONFIG',
        'global',
        `Push-to-talk voice ${parsed.data.voiceEnabled ? 'ENABLED' : `DISABLED (stopped ${stoppedActive} active)`}`
      );

      return res.json({ ok: true, voiceEnabled: parsed.data.voiceEnabled, stoppedActive });
    } catch (err) {
      return next(err);
    }
  });

  // Update moderation word lists (EN, BN, Banglish) and immediately refresh in-memory filter
  router.put('/config/moderation', async (req, res, next) => {
    try {
      const parsed = moderationWordsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid word lists.' });
      }

      const dedup = (arr) => [...new Set(arr.map((w) => w.trim()).filter(Boolean))];
      const blockedWords = {
        en: dedup(parsed.data.en),
        bn: dedup(parsed.data.bn),
        banglish: dedup(parsed.data.banglish),
      };

      await SiteConfig.updateOne(
        { _id: 'global' },
        { $set: { blockedWords, blockedWordsSeeded: true } }
      );
      invalidateSiteConfigCache();
      refreshModerationWords(blockedWords);

      await writeAudit(
        'UPDATE_MODERATION_WORDS',
        'global',
        `Updated lists (EN: ${blockedWords.en.length}, BN: ${blockedWords.bn.length}, Banglish: ${blockedWords.banglish.length})`
      );

      return res.json({ ok: true, blockedWords });
    } catch (err) {
      return next(err);
    }
  });

  // Admin audit log
  router.get('/audit-logs', async (_req, res, next) => {
    try {
      const logs = await AdminAuditLog.find({}).sort({ createdAt: -1 }).limit(100).lean();
      return res.json({
        logs: logs.map((l) => ({
          id: String(l._id),
          action: l.action,
          targetId: l.targetId,
          details: l.details,
          createdAt: l.createdAt,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
