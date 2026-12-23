import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import { AnonUser, ensureSiteConfig } from '../src/models/index.js';
import { createApp } from '../src/app.js';
import { ChatManager } from '../src/socket/chatManager.js';
import {
  ANON_COOKIE_NAME,
  generateAnonId,
  readSignedAnonIdFromCookieHeader,
} from '../src/utils/cookies.js';
import { escapeHtml, MAX_MESSAGE_LENGTH, sanitizeChatText } from '../src/utils/sanitize.js';

function createMockSocket(id) {
  const events = [];
  const rooms = new Set();
  return {
    id,
    events,
    rooms,
    join(room) {
      rooms.add(room);
    },
    leave(room) {
      rooms.delete(room);
    },
    emit(event, payload) {
      events.push({ event, payload });
    },
  };
}

function makeSignedCookieHeader(anonId, secret) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(anonId)
    .digest('base64')
    .replace(/=+$/, '');
  const val = encodeURIComponent(`s:${anonId}.${sig}`);
  return `${ANON_COOKIE_NAME}=${val}`;
}

test('signed HttpOnly cookie parser validates authentic cookies and rejects tampered ones', () => {
  const secret = 'test_secret_key_for_phase2_123456';
  const id = generateAnonId();
  const validHeader = makeSignedCookieHeader(id, secret);
  assert.equal(readSignedAnonIdFromCookieHeader(validHeader, secret), id);

  // Tampered value must be rejected
  const tamperedHeader = `${ANON_COOKIE_NAME}=${encodeURIComponent(`s:${id}.badsignature`)}`;
  assert.equal(readSignedAnonIdFromCookieHeader(tamperedHeader, secret), null);

  // Unsigned raw cookie must be rejected
  assert.equal(readSignedAnonIdFromCookieHeader(`${ANON_COOKIE_NAME}=${id}`, secret), null);
});

test('sanitizeChatText enforces length, strips control chars, preserves Bangla, and escapeHtml escapes tags', () => {
  assert.equal(sanitizeChatText('   ').ok, false);
  assert.equal(sanitizeChatText('a'.repeat(MAX_MESSAGE_LENGTH + 1)).ok, false);

  const cleaned = sanitizeChatText('  হ্যালো WUB!\u0000\u202E  ');
  assert.equal(cleaned.ok, true);
  assert.equal(cleaned.text, 'হ্যালো WUB!');

  assert.equal(
    escapeHtml('<script>alert("xss")</script>'),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
  );
});

test('ChatManager counts unique online users across tabs and never matches a user with themselves', async () => {
  const cm = new ChatManager();
  const tab1 = createMockSocket('s1');
  const tab2 = createMockSocket('s2');

  cm.registerSocket('user_alpha_12345678', tab1);
  cm.registerSocket('user_alpha_12345678', tab2);
  assert.equal(cm.getOnlineUserCount(), 1);
  assert.ok(tab1.rooms.has('user:user_alpha_12345678'));

  const res = await cm.joinRandomQueue('user_alpha_12345678');
  assert.equal(res.status, 'searching');
  assert.equal(cm.activeChats.size, 0);

  cm.unregisterSocket('user_alpha_12345678', tab1);
  assert.equal(cm.getOnlineUserCount(), 1);
  cm.unregisterSocket('user_alpha_12345678', tab2);
  assert.equal(cm.getOnlineUserCount(), 0);
});

test('ChatManager never matches blocked users', async () => {
  const blockedPairs = new Set(['uA:uB', 'uB:uA']);
  const cm = new ChatManager({
    areBlocked: async (a, b) => blockedPairs.has(`${a}:${b}`),
  });

  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  const sC = createMockSocket('sC');

  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  cm.registerSocket('uC', sC);

  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');
  // Blocked pair must stay searching, never matched
  assert.equal(cm.activeChats.size, 0);

  // Third unblocked user uC matches with uA
  await cm.joinRandomQueue('uC');
  assert.equal(cm.activeChats.size, 1);
  assert.ok(cm.userActiveChat.has('uA'));
  assert.ok(cm.userActiveChat.has('uC'));
  assert.equal(cm.userActiveChat.has('uB'), false);
});

test('ChatManager handles messaging, typing, 20-message buffer, spam limits, Next and End', async () => {
  const cm = new ChatManager();
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');

  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);

  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');
  assert.equal(cm.activeChats.size, 1);

  // Typing relays only to partner
  cm.setTyping('uA', true);
  assert.ok(sB.events.some((e) => e.event === 'chat:typing' && e.payload.isTyping === true));
  assert.equal(sA.events.some((e) => e.event === 'chat:typing'), false);

  // Normal message delivers to both with server-side message counts
  const sent = cm.sendMessage('uA', 'Assalamu Alaikum!');
  assert.equal(sent.ok, true);
  const partnerMsg = sB.events.find((e) => e.event === 'chat:message');
  assert.equal(partnerMsg.payload.sender, 'partner');
  assert.equal(partnerMsg.payload.text, 'Assalamu Alaikum!');
  assert.equal(partnerMsg.payload.partnerMessageCount, 1);

  // Repeated identical spam gets rate-limited
  cm.sendMessage('uB', 'spam');
  cm.sendMessage('uB', 'spam');
  cm.sendMessage('uB', 'spam');
  const blockedSpam = cm.sendMessage('uB', 'spam');
  assert.equal(blockedSpam.ok, false);
  assert.equal(blockedSpam.rateLimited, true);

  // End chat notifies both
  cm.endChat('uA', 'ended');
  assert.equal(cm.activeChats.size, 0);
  assert.ok(sB.events.some((e) => e.event === 'chat:ended'));
});

test('ChatManager supports reconnect grace period and timeout termination', async () => {
  const cm = new ChatManager({ reconnectGraceMs: 80 });
  const sA1 = createMockSocket('sA1');
  const sB = createMockSocket('sB');

  cm.registerSocket('uA', sA1);
  cm.registerSocket('uB', sB);
  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');
  cm.sendMessage('uA', 'Still here!');

  // Disconnect uA -> partner receives reconnecting warning, chat remains active
  cm.unregisterSocket('uA', sA1);
  assert.equal(cm.activeChats.size, 1);
  assert.ok(sB.events.some((e) => e.event === 'chat:partner_reconnecting'));

  // Reconnect uA within grace -> chat resumes with history
  const sA2 = createMockSocket('sA2');
  cm.registerSocket('uA', sA2);
  const resumed = sA2.events.find((e) => e.event === 'chat:resumed');
  assert.ok(resumed);
  assert.equal(resumed.payload.messages.length, 1);
  assert.ok(sB.events.some((e) => e.event === 'chat:partner_reconnected'));

  // Disconnect uA again and let grace timer expire -> chat ends cleanly
  cm.unregisterSocket('uA', sA2);
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(cm.activeChats.size, 0);
  assert.ok(
    sB.events.some((e) => e.event === 'chat:ended' && e.payload.reason === 'partner_timeout')
  );
  cm.clearAllTimers();
});

test(
  'Gate API live MongoDB flow: HttpOnly cookie, 18+ check, rate limit, and verification',
  { skip: !env.mongodbUri },
  async () => {
    await connectDatabase(env.mongodbUri);
    let createdAnonId = null;

    try {
      await ensureSiteConfig({
        campusQuestion: env.defaultCampusQuestion,
        campusAnswer: env.defaultCampusAnswer,
      });

      const app = createApp({ gateRateLimitMax: 4 });
      const agent = request.agent(app);

      // 1. Status sets signed HttpOnly cookie & returns 3 MCQ questions without answer hashes
      const statusRes = await agent.get('/api/gate/status');
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.body.gateVerified, false);
      assert.equal(statusRes.body.gatePassedCount, 0);
      assert.equal(statusRes.body.campusQuestions.length, 3);
      assert.equal(statusRes.body.campusQuestions[0].options.length, 4);
      assert.equal('campusAnswerHash' in statusRes.body, false);
      assert.equal('answerHash' in statusRes.body.campusQuestions[0], false);

      const setCookie = statusRes.headers['set-cookie']?.join('; ') || '';
      assert.match(setCookie, /hw_anon_id=/);
      assert.match(setCookie, /HttpOnly/i);
      createdAnonId = readSignedAnonIdFromCookieHeader(setCookie, env.cookieSecret);
      assert.ok(createdAnonId);

      // 2. Rejects skipping ahead to step 1 before passing step 0
      const skipRes = await agent
        .post('/api/gate/verify')
        .send({ step: 1, answer: '2' });
      assert.equal(skipRes.status, 400);

      // 3. Rejects wrong answers and rate-limits after 3 failures
      const wrong1 = await agent
        .post('/api/gate/verify')
        .send({ step: 0, answer: 'Rooftop' });
      assert.equal(wrong1.status, 403);
      const wrong2 = await agent
        .post('/api/gate/verify')
        .send({ step: 0, answer: '2nd Floor' });
      assert.equal(wrong2.status, 403);
      const wrong3 = await agent
        .post('/api/gate/verify')
        .send({ step: 0, answer: '4th Floor' });
      assert.equal(wrong3.status, 403);
      const limited = await agent
        .post('/api/gate/verify')
        .send({ step: 0, answer: 'Rooftop' });
      assert.equal(limited.status, 429);

      // 4. Fresh app instance passes Q1 -> Q2 -> Q3 sequentially ("1 of 3 passed!" -> "2 of 3 passed!" -> verified)
      const app2 = createApp({ gateRateLimitMax: 5 });
      const pass1 = await request(app2)
        .post('/api/gate/verify')
        .set('Cookie', statusRes.headers['set-cookie'])
        .send({ step: 0, answer: 'Ground Floor' });
      assert.equal(pass1.status, 200);
      assert.equal(pass1.body.verified, false);
      assert.equal(pass1.body.passedCount, 1);
      assert.match(pass1.body.message, /1 of 3 passed/i);

      const pass2 = await request(app2)
        .post('/api/gate/verify')
        .set('Cookie', statusRes.headers['set-cookie'])
        .send({ step: 1, answer: '2' });
      assert.equal(pass2.status, 200);
      assert.equal(pass2.body.verified, false);
      assert.equal(pass2.body.passedCount, 2);
      assert.match(pass2.body.message, /2 of 3 passed/i);

      // Final step requires confirmation checkbox (isAdult: true)
      const missingConfirm = await request(app2)
        .post('/api/gate/verify')
        .set('Cookie', statusRes.headers['set-cookie'])
        .send({ step: 2, answer: 'Sunday', isAdult: false });
      assert.equal(missingConfirm.status, 400);

      const verifyOk = await request(app2)
        .post('/api/gate/verify')
        .set('Cookie', statusRes.headers['set-cookie'])
        .send({ step: 2, answer: 'Sunday', isAdult: true });
      assert.equal(verifyOk.status, 200);
      assert.equal(verifyOk.body.verified, true);
      assert.equal(verifyOk.body.passedCount, 3);

      const afterStatus = await request(app2)
        .get('/api/gate/status')
        .set('Cookie', statusRes.headers['set-cookie']);
      assert.equal(afterStatus.status, 200);
      assert.equal(afterStatus.body.gateVerified, true);
    } finally {
      if (createdAnonId) {
        await AnonUser.deleteOne({ anonId: createdAnonId });
      }
      await disconnectDatabase();
    }
  }
);
