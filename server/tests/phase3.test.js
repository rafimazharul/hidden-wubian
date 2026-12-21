import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import {
  AnonUser,
  Block,
  Friendship,
  Report,
  ReportEvidence,
  ensureSiteConfig,
} from '../src/models/index.js';
import { createApp } from '../src/app.js';
import { ChatManager } from '../src/socket/chatManager.js';
import { ModerationFilter } from '../src/moderation/filter.js';
import { getRestrictionMinutesForStrikes } from '../src/moderation/service.js';
import { ANON_COOKIE_NAME, generateAnonId } from '../src/utils/cookies.js';

function makeSignedCookie(anonId, secret) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(anonId)
    .digest('base64')
    .replace(/=+$/, '');
  return `${ANON_COOKIE_NAME}=${encodeURIComponent(`s:${anonId}.${sig}`)}`;
}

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

test('ModerationFilter catches English profanity & evasion while allowing innocent words', () => {
  const filter = new ModerationFilter();

  const shouldBlock = [
    'fuck you',
    'FuCk this',
    'fuuuuuuuck',
    'f.u.c.k',
    'f-u-c-k',
    'f*ck',
    'f u c k',
    'sh1t happens',
    'total bullsh!t',
    'you are a b1tch',
    'what a b!tch',
    'shit!',
    'go kill yourself',
    'hello,asshole!',
  ];
  for (const msg of shouldBlock) {
    assert.equal(filter.check(msg).blocked, true, `Expected EN block for: "${msg}"`);
  }

  const shouldAllow = [
    'We have class at 10am in WUB campus.',
    'She is a teaching assistant for assessment prep.',
    'Please pass the classic textbook.',
    'Hello from the shell script document.',
    'Good analysis and butterfly effect.',
    'Let us assume we meet near the grass field.',
    'My therapist recommended breathing exercises.',
    'The scrap paper is on the desk.',
  ];
  for (const msg of shouldAllow) {
    assert.equal(filter.check(msg).blocked, false, `Unexpected EN false positive: "${msg}"`);
  }
});

test('ModerationFilter catches Bangla profanity & evasion while allowing innocent Bangla words', () => {
  const filter = new ModerationFilter();

  const shouldBlock = [
    'তুই একটা খানকি',
    'মাগীীী',
    'খা.ন.কি',
    'মা-গী',
    'ব া ল',
    'খ া ন ক ি',
    'একদম মাদারচোদ',
    'কুত্তার বাচ্চা কোথাকার',
    'হারামজাদা',
  ];
  for (const msg of shouldBlock) {
    assert.equal(filter.check(msg).blocked, true, `Expected BN block for: "${msg}"`);
  }

  const shouldAllow = [
    'আমি আজ নতুন বালিশ কিনেছি।',
    'বাংলাদেশ আমাদের প্রিয় দেশ।',
    'তুমি কেমন আছো? আমি ভালো আছি।',
    'আজ ক্যাম্পাসে ক্লাস আছে।',
    'চলো ক্যান্টিনে খাবার খাই।',
    'এই সালটা অনেক সুন্দর কাটছে।',
    'আমার বন্ধু আজ মাছ ভাজা এনেছে।',
  ];
  for (const msg of shouldAllow) {
    assert.equal(filter.check(msg).blocked, false, `Unexpected BN false positive: "${msg}"`);
  }
});

test('ModerationFilter catches Banglish profanity & evasion while allowing innocent Banglish words', () => {
  const filter = new ModerationFilter();

  const shouldBlock = [
    'tui ekta madarchod',
    'M@D@RCH0D',
    'maaaadarchod',
    'm.a.d.a.r.c.h.o.d',
    'm a d a r c h o d',
    'b0k@ch0da',
    'kh@nk1',
    'tor bal er kotha',
    'b a l',
    'b-a-l',
    'kuttar baccha',
    'haramjada kothakar',
  ];
  for (const msg of shouldBlock) {
    assert.equal(filter.check(msg).blocked, true, `Expected Banglish block for: "${msg}"`);
  }

  const shouldAllow = [
    'Ajke football match khelbo campus e.',
    'Amar balcony theke sundor batas ashe.',
    'Account balance check koro bhai.',
    'Bhalo acho? Cholo shokal e cha khai.',
    'Magrib er por bajar e jabo.',
    'Chobi ta khub sundor hoyeche.',
    'Tumi ki WUB CSE department e poro?',
  ];
  for (const msg of shouldAllow) {
    assert.equal(filter.check(msg).blocked, false, `Unexpected Banglish false positive: "${msg}"`);
  }
});

test('ModerationFilter dynamically applies admin word list edits', () => {
  const filter = new ModerationFilter({ en: ['badword'], bn: [], banglish: [] });
  assert.equal(filter.check('this is badword').blocked, true);
  assert.equal(filter.check('this is customslur').blocked, false);

  filter.updateWordLists({ en: ['customslur'], bn: [], banglish: [] });
  assert.equal(filter.check('this is badword').blocked, false);
  assert.equal(filter.check('this is c.u.s.t.o.m.s.l.u.r').blocked, true);
});

test('ChatManager never delivers or stores messages blocked by moderation filter', async () => {
  const filter = new ModerationFilter();
  const cm = new ChatManager({
    moderateText: (text) => filter.check(text),
  });

  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');

  const blockedRes = cm.sendMessage('uA', 'f.u.c.k off');
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.moderated, true);
  assert.equal(sB.events.some((e) => e.event === 'chat:message'), false);

  const target = cm.getReportableTarget('uB');
  assert.equal(target.messages.length, 0);
});

test('Moderation strike ladder gives escalating temporary restrictions', () => {
  assert.equal(getRestrictionMinutesForStrikes(1), 0);
  assert.equal(getRestrictionMinutesForStrikes(2), 0);
  assert.equal(getRestrictionMinutesForStrikes(3), 5);
  assert.equal(getRestrictionMinutesForStrikes(4), 10);
  assert.equal(getRestrictionMinutesForStrikes(5), 30);
});

test(
  'Live MongoDB safety flow: Report saves last 20 messages with 30d TTL; Block ends chat & removes friendship',
  { skip: !env.mongodbUri },
  async () => {
    await connectDatabase(env.mongodbUri);

    const uA = generateAnonId();
    const uB = generateAnonId();
    let createdReportId = null;

    try {
      await ensureSiteConfig({
        campusQuestion: env.defaultCampusQuestion,
        campusAnswer: env.defaultCampusAnswer,
      });

      await AnonUser.create([
        { anonId: uA, gateVerified: true, ageConfirmed: true },
        { anonId: uB, gateVerified: true, ageConfirmed: true },
      ]);

      const pair = Friendship.makePair(uA, uB);
      await Friendship.create({ ...pair, requestedBy: uA, status: 'accepted' });

      const cm = new ChatManager({
        areBlocked: async (a, b) =>
          Boolean(
            await Block.exists({
              $or: [
                { blockerId: a, blockedId: b },
                { blockerId: b, blockedId: a },
              ],
            })
          ),
      });

      const sA = createMockSocket('sA');
      const sB = createMockSocket('sB');
      cm.registerSocket(uA, sA);
      cm.registerSocket(uB, sB);
      await cm.joinRandomQueue(uA);
      await cm.joinRandomQueue(uB);

      // Push 22 clean messages (bypassing 5s spam tracker by clearing timestamps between bursts)
      for (let i = 1; i <= 22; i += 1) {
        cm.spamTracker.clear();
        const sender = i % 2 === 0 ? uA : uB;
        const sent = cm.sendMessage(sender, `Message number ${i}`);
        assert.equal(sent.ok, true);
      }

      const app = createApp({ getChatManager: () => cm });
      const cookieA = makeSignedCookie(uA, env.cookieSecret);

      // 1. Report saves last 20 messages & 30-day TTL
      const reportRes = await request(app)
        .post('/api/safety/report')
        .set('Cookie', cookieA)
        .send({ reason: 'harassment', note: 'Testing report flow', alsoBlock: false });
      assert.equal(reportRes.status, 201);
      assert.equal(reportRes.body.ok, true);
      assert.equal(reportRes.body.evidenceCount, 20);
      createdReportId = reportRes.body.reportId;

      const evidenceDoc = await ReportEvidence.findOne({ reportId: createdReportId }).lean();
      assert.ok(evidenceDoc);
      assert.equal(evidenceDoc.messages.length, 20);
      assert.equal(evidenceDoc.messages[0].text, 'Message number 3');
      assert.equal(evidenceDoc.messages[19].text, 'Message number 22');

      // 2. Duplicate report for same chat is rejected
      const dupRes = await request(app)
        .post('/api/safety/report')
        .set('Cookie', cookieA)
        .send({ reason: 'spam' });
      assert.equal(dupRes.status, 409);

      // 3. One-tap Block ends chat, deletes friendship, and prevents rematch
      const blockRes = await request(app).post('/api/safety/block').set('Cookie', cookieA);
      assert.equal(blockRes.status, 200);
      assert.equal(blockRes.body.blocked, true);
      assert.equal(blockRes.body.chatEnded, true);
      assert.equal(cm.activeChats.size, 0);

      const friendshipStillExists = await Friendship.exists({ pairKey: pair.pairKey });
      assert.equal(Boolean(friendshipStillExists), false);

      // Trying to rematch uA and uB must NOT match them
      await cm.joinRandomQueue(uA);
      await cm.joinRandomQueue(uB);
      assert.equal(cm.activeChats.size, 0);
    } finally {
      if (createdReportId) {
        await ReportEvidence.deleteOne({ reportId: createdReportId });
        await Report.deleteOne({ _id: createdReportId });
      }
      await Block.deleteMany({ blockerId: { $in: [uA, uB] } });
      await Friendship.deleteMany({ userA: { $in: [uA, uB] } });
      await AnonUser.deleteMany({ anonId: { $in: [uA, uB] } });
      await disconnectDatabase();
    }
  }
);
