import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import {
  AdminAuditLog,
  AnonUser,
  Block,
  Feedback,
  Report,
  ReportEvidence,
  SiteConfig,
  ensureSiteConfig,
  verifyCampusAnswer,
} from '../src/models/index.js';
import { AdminAuthManager } from '../src/middleware/adminAuth.js';
import { createApp } from '../src/app.js';
import { checkMessageModeration, loadModerationWordsFromDb } from '../src/moderation/service.js';
import { generateAnonId, readSignedAnonIdFromCookieHeader } from '../src/utils/cookies.js';

test('AdminAuthManager enforces single-admin credentials, 5-failure lockout, session expiry, and CSRF', async () => {
  const hash = await bcrypt.hash('SuperSecretAdminPass123!', 10);
  const auth = new AdminAuthManager({
    adminEmail: 'boss@wub.edu.bd',
    adminPasswordHash: hash,
    sessionTtlMs: 60,
    maxFailedLogins: 5,
    lockoutMs: 5000,
  });

  // 5 failed attempts trigger lockout
  for (let i = 0; i < 4; i += 1) {
    const res = await auth.verifyCredentials('boss@wub.edu.bd', 'wrong', '1.2.3.4');
    assert.equal(res.ok, false);
    assert.equal(res.status, 401);
  }
  const fifth = await auth.verifyCredentials('boss@wub.edu.bd', 'wrong', '1.2.3.4');
  assert.equal(fifth.ok, false);
  assert.equal(fifth.status, 429);
  assert.equal(fifth.locked, true);

  // Even the real password is blocked while locked out
  const duringLockout = await auth.verifyCredentials(
    'boss@wub.edu.bd',
    'SuperSecretAdminPass123!',
    '1.2.3.4'
  );
  assert.equal(duringLockout.ok, false);
  assert.equal(duringLockout.status, 429);

  // Fresh manager verifies valid case-insensitive login, CSRF, and expiry
  const auth2 = new AdminAuthManager({
    adminEmail: 'boss@wub.edu.bd',
    adminPasswordHash: hash,
    sessionTtlMs: 60,
  });
  const ok = await auth2.verifyCredentials('BOSS@WUB.EDU.BD', 'SuperSecretAdminPass123!', '5.6.7.8');
  assert.equal(ok.ok, true);
  assert.ok(ok.session.csrfToken);
  assert.equal(auth2.verifyCsrf(ok.session, ok.session.csrfToken), true);
  assert.equal(auth2.verifyCsrf(ok.session, 'bad_token'), false);

  // Session expires cleanly after TTL
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(auth2.getSession(ok.session.id), null);
});

test('All protected admin endpoints return 401 without authentication', async () => {
  const hash = await bcrypt.hash('AnotherStrongPass999!', 10);
  const auth = new AdminAuthManager({
    adminEmail: 'boss@wub.edu.bd',
    adminPasswordHash: hash,
  });
  const app = createApp({ adminAuthManager: auth });

  for (const endpoint of [
    ['get', '/api/admin/overview'],
    ['get', '/api/admin/analytics'],
    ['get', '/api/admin/reports'],
    ['get', '/api/admin/users/banned'],
    ['get', '/api/admin/blocks'],
    ['get', '/api/admin/feedback'],
    ['get', '/api/admin/audit-logs'],
    ['put', '/api/admin/config/announcement'],
    ['put', '/api/admin/config/maintenance'],
    ['put', '/api/admin/config/campus-gate'],
    ['put', '/api/admin/config/moderation'],
    ['post', '/api/admin/logout'],
  ]) {
    const [method, url] = endpoint;
    const res = await request(app)[method](url);
    assert.equal(res.status, 401, `Expected 401 for ${method.toUpperCase()} ${url}`);
  }
});

test(
  'Live MongoDB Admin full workflow: login, CSRF, overview, analytics, reports, ban/unban, site config, audit log, logout',
  { skip: !env.mongodbUri },
  async () => {
    await connectDatabase(env.mongodbUri);

    const originalConfig = await ensureSiteConfig({
      campusQuestion: env.defaultCampusQuestion,
      campusAnswer: env.defaultCampusAnswer,
    });

    const testAnonId = generateAnonId();
    let createdReportId = null;
    let fbAnonId = null;
    const auditStart = new Date();

    try {
      await AnonUser.create({ anonId: testAnonId, gateVerified: true, ageConfirmed: true });
      const report = await Report.create({
        reporterId: 'reporter_test_id',
        reportedId: testAnonId,
        chatType: 'random',
        reason: 'harassment',
        note: 'Phase 5 admin test report',
        evidenceExpiresAt: new Date(Date.now() + 30 * 86400 * 1000),
      });
      createdReportId = report._id;
      await ReportEvidence.create({
        reportId: report._id,
        messages: [{ senderRole: 'reported', text: 'sample evidence', sentAt: new Date() }],
        expiresAt: report.evidenceExpiresAt,
      });

      const passHash = await bcrypt.hash('AdminTestPass!2026', 10);
      const auth = new AdminAuthManager({
        adminEmail: 'testadmin@wub.edu.bd',
        adminPasswordHash: passHash,
      });

      let kickedId = null;
      const app = createApp({
        adminAuthManager: auth,
        getChatManager: () => ({
          getMetrics: () => ({ onlineUsers: 4, waitingUsers: 1, activeChats: 1 }),
          leaveQueue() {},
          userActiveChat: new Map(),
        }),
        kickBannedUser: (id) => {
          kickedId = id;
        },
      });

      const agent = request.agent(app);

      // 1. Login sets HttpOnly SameSite=Strict cookie & returns csrfToken
      const loginRes = await agent
        .post('/api/admin/login')
        .send({ email: 'testadmin@wub.edu.bd', password: 'AdminTestPass!2026' });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.body.authenticated, true);
      const csrf = loginRes.body.csrfToken;
      assert.ok(csrf);

      const cookieHeader = loginRes.headers['set-cookie']?.join('; ') || '';
      assert.match(cookieHeader, /hw_admin_session=/);
      assert.match(cookieHeader, /HttpOnly/i);
      assert.match(cookieHeader, /SameSite=Strict/i);

      // 2. Mutating request WITHOUT CSRF token is rejected with 403
      const noCsrf = await agent
        .put('/api/admin/config/announcement')
        .send({ announcement: 'Blocked without CSRF' });
      assert.equal(noCsrf.status, 403);

      // 3. Overview & Analytics return real structured data
      const ovRes = await agent.get('/api/admin/overview');
      assert.equal(ovRes.status, 200);
      assert.equal(ovRes.body.live.onlineUsers, 4);
      assert.equal('campusAnswerHash' in ovRes.body.config, false);

      const anRes = await agent.get('/api/admin/analytics');
      assert.equal(anRes.status, 200);
      assert.match(anRes.body.note, /approximate/i);
      assert.ok(Array.isArray(anRes.body.daily));

      // 4. Reports, Evidence view & Resolve
      const evRes = await agent.get(`/api/admin/reports/${createdReportId}/evidence`);
      assert.equal(evRes.status, 200);
      assert.equal(evRes.body.messages.length, 1);

      const resolveRes = await agent
        .post(`/api/admin/reports/${createdReportId}/resolve`)
        .set('x-csrf-token', csrf)
        .send({ status: 'resolved', resolutionNote: 'Handled' });
      assert.equal(resolveRes.status, 200);

      // 5. Ban & Unban anonymous user
      const banRes = await agent
        .post(`/api/admin/users/${testAnonId}/ban`)
        .set('x-csrf-token', csrf)
        .send({ reason: 'Test ban' });
      assert.equal(banRes.status, 200);
      assert.equal(kickedId, testAnonId);

      const unbanRes = await agent
        .post(`/api/admin/users/${testAnonId}/unban`)
        .set('x-csrf-token', csrf)
        .send({});
      assert.equal(unbanRes.status, 200);

      // 5b. List and remove user-to-user Block from admin dashboard (with CSRF check)
      const testBlock = await Block.create({
        blockerId: 'reporter_test_id',
        blockedId: testAnonId,
      });
      const blocksListRes = await agent.get('/api/admin/blocks');
      assert.equal(blocksListRes.status, 200);
      assert.ok(blocksListRes.body.blocks.some((b) => b.id === String(testBlock._id)));

      const unblockNoCsrf = await agent.delete(`/api/admin/blocks/${testBlock._id}`);
      assert.equal(unblockNoCsrf.status, 403);

      const unblockOk = await agent
        .delete(`/api/admin/blocks/${testBlock._id}`)
        .set('x-csrf-token', csrf);
      assert.equal(unblockOk.status, 200);
      assert.equal(Boolean(await Block.exists({ _id: testBlock._id })), false);

      // 6. Update Campus Gate question & answer (stores bcrypt hash only)
      const gateRes = await agent
        .put('/api/admin/config/campus-gate')
        .set('x-csrf-token', csrf)
        .send({ campusQuestion: 'Temporary test question?', campusAnswer: 'secretcamp' });
      assert.equal(gateRes.status, 200);
      const updatedCfg = await SiteConfig.findById('global').lean();
      assert.equal(await verifyCampusAnswer('secretcamp', updatedCfg.campusAnswerHash), true);

      // 7. Edit moderation word lists & verify live in-memory reload
      const modRes = await agent
        .put('/api/admin/config/moderation')
        .set('x-csrf-token', csrf)
        .send({ en: ['xylophonebad'], bn: ['টেস্টগালি'], banglish: ['testgali'] });
      assert.equal(modRes.status, 200);
      assert.equal(checkMessageModeration('xylophonebad').blocked, true);
      assert.equal(checkMessageModeration('টেস্টগালি').blocked, true);

      // 7b. Public user submits feedback -> Admin views, marks resolved, and deletes it
      const fbSubmit = await request(app)
        .post('/api/feedback')
        .send({ category: 'feature', message: 'Love the message edit option!', page: '/faq' });
      assert.equal(fbSubmit.status, 201);
      assert.equal(fbSubmit.body.ok, true);
      fbAnonId = readSignedAnonIdFromCookieHeader(
        fbSubmit.headers['set-cookie']?.join('; ') || '',
        env.cookieSecret
      );
      const fbId = fbSubmit.body.id;

      const fbList = await agent.get('/api/admin/feedback?status=new');
      assert.equal(fbList.status, 200);
      assert.ok(fbList.body.feedback.some((f) => f.id === fbId && f.category === 'feature'));

      const fbResolve = await agent
        .post(`/api/admin/feedback/${fbId}/status`)
        .set('x-csrf-token', csrf)
        .send({ status: 'resolved' });
      assert.equal(fbResolve.status, 200);
      assert.equal(fbResolve.body.status, 'resolved');

      const fbDel = await agent
        .delete(`/api/admin/feedback/${fbId}`)
        .set('x-csrf-token', csrf);
      assert.equal(fbDel.status, 200);
      assert.equal(fbDel.body.deleted, true);

      // 8. Audit logs captured admin actions
      const auditRes = await agent.get('/api/admin/audit-logs');
      assert.equal(auditRes.status, 200);
      assert.ok(auditRes.body.logs.some((l) => l.action === 'BAN_USER'));
      assert.ok(auditRes.body.logs.some((l) => l.action === 'UNBLOCK_PAIR'));
      assert.ok(auditRes.body.logs.some((l) => l.action === 'UPDATE_MODERATION_WORDS'));

      // 9. Logout invalidates session
      const logoutRes = await agent
        .post('/api/admin/logout')
        .set('x-csrf-token', csrf)
        .send({});
      assert.equal(logoutRes.status, 200);

      const afterLogout = await agent.get('/api/admin/overview');
      assert.equal(afterLogout.status, 401);
    } finally {
      // Restore original SiteConfig & moderation words cleanly
      await SiteConfig.updateOne(
        { _id: 'global' },
        {
          $set: {
            campusQuestion: originalConfig.campusQuestion,
            campusAnswerHash: originalConfig.campusAnswerHash,
            maintenanceMode: originalConfig.maintenanceMode,
            maintenanceMessage: originalConfig.maintenanceMessage,
            announcement: originalConfig.announcement,
            blockedWords: originalConfig.blockedWords,
            blockedWordsSeeded: true,
          },
        }
      );
      await loadModerationWordsFromDb();

      if (createdReportId) {
        await ReportEvidence.deleteOne({ reportId: createdReportId });
        await Report.deleteOne({ _id: createdReportId });
      }
      await Block.deleteMany({ blockedId: testAnonId });
      await Feedback.deleteMany({ message: 'Love the message edit option!' });
      await AnonUser.deleteOne({ anonId: testAnonId });
      if (fbAnonId) await AnonUser.deleteOne({ anonId: fbAnonId });
      await AdminAuditLog.deleteMany({ createdAt: { $gte: auditStart } });
      await disconnectDatabase();
    }
  }
);
