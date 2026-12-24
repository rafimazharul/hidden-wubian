import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import {
  AdminAuditLog,
  AnonUser,
  Report,
  ReportEvidence,
  SiteConfig,
  ensureSiteConfig,
} from '../src/models/index.js';
import { createApp } from '../src/app.js';
import { AdminAuthManager } from '../src/middleware/adminAuth.js';
import { ChatManager } from '../src/socket/chatManager.js';
import { FriendInviteManager } from '../src/socket/friendManager.js';
import { FREE_STUN_SERVERS, getIceServers } from '../src/services/iceService.js';
import { ANON_COOKIE_NAME, generateAnonId } from '../src/utils/cookies.js';
import { clearAllCaches } from '../src/services/cacheService.js';

function createMockSocket(id) {
  const events = [];
  return {
    id,
    events,
    join() {},
    leave() {},
    emit(event, payload) {
      events.push({ event, payload });
    },
  };
}

function makeSignedCookie(anonId, secret) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(anonId)
    .digest('base64')
    .replace(/=+$/, '');
  return `${ANON_COOKIE_NAME}=${encodeURIComponent(`s:${anonId}.${sig}`)}`;
}

test('getIceServers returns free Cloudflare and Google STUN servers by default', async () => {
  const servers = await getIceServers();
  assert.ok(Array.isArray(servers) && servers.length >= FREE_STUN_SERVERS.length);
  assert.ok(servers.some((s) => String(s.urls).includes('stun.cloudflare.com')));
  assert.ok(servers.some((s) => String(s.urls).includes('stun.l.google.com')));
});

test('Voice requests and friend chat invites allow at most 3 unaccepted attempts per user', async () => {
  const cm = new ChatManager();
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');

  // 3 declined voice requests succeed; 4th is blocked
  for (let i = 0; i < 3; i += 1) {
    assert.equal(cm.requestVoice('uA').ok, true);
    assert.equal(cm.respondVoiceRequest('uB', false).ok, true);
  }
  const fourthVoice = cm.requestVoice('uA');
  assert.equal(fourthVoice.ok, false);
  assert.equal(fourthVoice.limitReached, true);

  // Partner (uB) still has their own 3-request allowance
  assert.equal(cm.requestVoice('uB').ok, true);
  cm.endChat('uA', 'ended');

  // Friend chat invites: 3 declined invites allowed; 4th is blocked
  const fim = new FriendInviteManager({
    chatManager: cm,
    verifyFriendshipAndUnblocked: async () => ({ ok: true, friendId: 'uB' }),
  });
  for (let i = 0; i < 3; i += 1) {
    const inv = await fim.sendInvite('uA', '65a1b2c3d4e5f60718293041');
    assert.equal(inv.ok, true);
    assert.equal((await fim.respondToInvite('uB', inv.inviteId, false)).ok, true);
  }
  const fourthInvite = await fim.sendInvite('uA', '65a1b2c3d4e5f60718293041');
  assert.equal(fourthInvite.ok, false);
  assert.equal(fourthInvite.limitReached, true);
  fim.clearAllTimers();
  cm.clearAllTimers();
});

test('Voice consent requires fresh agreement per chat, supports decline, and works in random and friend chats', async () => {
  const cm = new ChatManager();
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);

  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');

  // Request voice -> partner gets voice:requested; requester cannot self-accept
  assert.equal(cm.requestVoice('uA').ok, true);
  assert.ok(sB.events.some((e) => e.event === 'voice:requested'));
  assert.equal(cm.respondVoiceRequest('uA', true, FREE_STUN_SERVERS).ok, false);

  // Decline resets cleanly to off
  const dec = cm.respondVoiceRequest('uB', false);
  assert.equal(dec.ok, true);
  assert.equal(dec.accepted, false);
  assert.equal(cm.getActiveSession('uA').voice.status, 'off');

  // Re-request & accept -> starts voice with deterministic offerer/answerer roles
  assert.equal(cm.requestVoice('uA').ok, true);
  const acc = cm.respondVoiceRequest('uB', true, FREE_STUN_SERVERS);
  assert.equal(acc.ok, true);
  assert.equal(acc.accepted, true);

  const aStarted = sA.events.find((e) => e.event === 'voice:started');
  const bStarted = sB.events.find((e) => e.event === 'voice:started');
  assert.equal(aStarted.payload.role, 'offerer');
  assert.equal(bStarted.payload.role, 'answerer');
  assert.equal(aStarted.payload.maxTurnSeconds, 60);

  // Ending chat stops voice and next chat starts fresh (never carries over)
  cm.endChat('uA', 'ended');
  assert.ok(sA.events.some((e) => e.event === 'voice:stopped'));
  assert.ok(sB.events.some((e) => e.event === 'voice:stopped'));

  // Friend chat also starts with voice OFF and supports voice consent
  const friendSession = await cm.startSession('uA', 'uB', 'friend', '65f000000000000000000099');
  assert.equal(friendSession.voice.status, 'off');
  assert.equal(cm.requestVoice('uB').ok, true);
  assert.equal(cm.respondVoiceRequest('uA', true, FREE_STUN_SERVERS).ok, true);
  cm.clearAllTimers();
});

test('Server floor referee enforces 1 speaker at a time, busy rejection, 60s time limit, signaling isolation, and zero friend-unlock credit', async () => {
  const cm = new ChatManager({ maxVoiceTurnMs: 80 });
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  const sOutsider = createMockSocket('sOutsider');
  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  cm.registerSocket('uOutsider', sOutsider);

  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');
  cm.requestVoice('uA');
  cm.respondVoiceRequest('uB', true, FREE_STUN_SERVERS);

  // uA presses first -> granted; uB pressing simultaneously -> busy!
  const grantA = cm.requestVoiceFloor('uA');
  assert.equal(grantA.ok, true);
  assert.equal(grantA.granted, true);

  const busyB = cm.requestVoiceFloor('uB');
  assert.equal(busyB.ok, false);
  assert.equal(busyB.busy, true);

  // uB cannot release uA's floor
  const badRelease = cm.releaseVoiceFloor('uB');
  assert.equal(badRelease.released, false);
  assert.equal(cm.getActiveSession('uA').voice.floorHolder, 'uA');

  // Auto-release after turn time limit
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(cm.getActiveSession('uA').voice.floorHolder, null);
  const timeoutEvt = sA.events.filter((e) => e.event === 'voice:floor_changed').at(-1);
  assert.equal(timeoutEvt.payload.holder, 'none');
  assert.equal(timeoutEvt.payload.reason, 'time_limit');

  // Now uB can take the floor and release it manually
  assert.equal(cm.requestVoiceFloor('uB').ok, true);
  assert.equal(cm.releaseVoiceFloor('uB').released, true);
  assert.equal(cm.getActiveSession('uA').voice.floorHolder, null);

  // Signaling relays only between chat participants and rejects outsiders / bad types
  assert.equal(cm.relayVoiceSignal('uOutsider', { type: 'offer', data: { sdp: 'x' } }).ok, false);
  assert.equal(cm.relayVoiceSignal('uA', { type: 'invalid', data: {} }).ok, false);
  assert.equal(cm.relayVoiceSignal('uA', { type: 'offer', data: { type: 'offer', sdp: 'v=0' } }).ok, true);
  assert.ok(sB.events.some((e) => e.event === 'voice:signal' && e.payload.type === 'offer'));

  // Voice never counts toward the 5-message friend unlock!
  const sess = cm.getActiveSession('uA');
  assert.equal(sess.messageCounts.uA, 0);
  assert.equal(sess.messageCounts.uB, 0);
  assert.equal(sess.friendUnlocked, false);

  // Disconnect immediately stops voice & frees floor
  cm.requestVoiceFloor('uA');
  cm.unregisterSocket('uA', sA);
  assert.equal(sess.voice.status, 'off');
  assert.equal(sess.voice.floorHolder, null);
  assert.ok(sB.events.some((e) => e.event === 'voice:stopped' && e.payload.reason === 'partner_disconnected'));

  cm.clearAllTimers();
});

test(
  'Live MongoDB Report during voice stops voice & records text + voice note (no audio), and Admin can toggle voice ON/OFF',
  { skip: !env.mongodbUri },
  async () => {
    await connectDatabase(env.mongodbUri);
    clearAllCaches();

    const originalConfig = await ensureSiteConfig({
      campusQuestion: env.defaultCampusQuestion,
      campusAnswer: env.defaultCampusAnswer,
    });

    const uA = generateAnonId();
    const uB = generateAnonId();
    let createdReportId = null;
    const auditStart = new Date();

    try {
      await AnonUser.create([
        { anonId: uA, gateVerified: true, ageConfirmed: true },
        { anonId: uB, gateVerified: true, ageConfirmed: true },
      ]);

      const cm = new ChatManager();
      const sA = createMockSocket('sA');
      const sB = createMockSocket('sB');
      cm.registerSocket(uA, sA);
      cm.registerSocket(uB, sB);

      await cm.joinRandomQueue(uA);
      await cm.joinRandomQueue(uB);
      cm.sendMessage(uA, 'Hello before voice');
      cm.requestVoice(uA);
      cm.respondVoiceRequest(uB, true, FREE_STUN_SERVERS);
      assert.equal(cm.getActiveSession(uA).voice.status, 'active');

      const passHash = await bcrypt.hash('VoiceAdminPass!2026', 8);
      const auth = new AdminAuthManager({
        adminEmail: 'voiceadmin@wub.edu.bd',
        adminPasswordHash: passHash,
      });

      const app = createApp({
        getChatManager: () => cm,
        adminAuthManager: auth,
      });

      const cookieA = makeSignedCookie(uA, env.cookieSecret);

      // 1. Report during voice stops voice immediately & saves text + voiceWasActive note (no audio)
      const repRes = await request(app)
        .post('/api/safety/report')
        .set('Cookie', cookieA)
        .send({ reason: 'harassment', note: 'Spoke rudely', alsoBlock: false });

      assert.equal(repRes.status, 201);
      createdReportId = repRes.body.reportId;
      assert.equal(cm.getActiveSession(uA).voice.status, 'off');

      const repDoc = await Report.findById(createdReportId).lean();
      assert.equal(repDoc.voiceWasActive, true);
      assert.match(repDoc.note, /Voice was active during this chat/i);

      const evDoc = await ReportEvidence.findOne({ reportId: repDoc._id }).lean();
      assert.equal(evDoc.messages.length, 1);
      assert.equal(evDoc.messages[0].text, 'Hello before voice');

      // 2. Restart voice, then Admin disables voice site-wide -> active voice stops immediately!
      cm.requestVoice(uA);
      cm.respondVoiceRequest(uB, true, FREE_STUN_SERVERS);
      assert.equal(cm.getActiveSession(uA).voice.status, 'active');

      const agent = request.agent(app);
      const loginRes = await agent
        .post('/api/admin/login')
        .send({ email: 'voiceadmin@wub.edu.bd', password: 'VoiceAdminPass!2026' });
      assert.equal(loginRes.status, 200);
      const csrf = loginRes.body.csrfToken;

      const disableRes = await agent
        .put('/api/admin/config/voice')
        .set('x-csrf-token', csrf)
        .send({ voiceEnabled: false });
      assert.equal(disableRes.status, 200);
      assert.equal(disableRes.body.voiceEnabled, false);
      assert.equal(disableRes.body.stoppedActive, 1);
      assert.equal(cm.getActiveSession(uA).voice.status, 'off');

      const siteInfo = await request(app).get('/api/site-info');
      assert.equal(siteInfo.body.voiceEnabled, false);

      cm.clearAllTimers();
    } finally {
      await SiteConfig.updateOne(
        { _id: 'global' },
        { $set: { voiceEnabled: originalConfig.voiceEnabled !== false } }
      );
      clearAllCaches();
      if (createdReportId) {
        await ReportEvidence.deleteOne({ reportId: createdReportId });
        await Report.deleteOne({ _id: createdReportId });
      }
      await AnonUser.deleteMany({ anonId: { $in: [uA, uB] } });
      await AdminAuditLog.deleteMany({ createdAt: { $gte: auditStart } });
      await disconnectDatabase();
    }
  }
);
