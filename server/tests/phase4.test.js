import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import { AnonUser, Block, Friendship } from '../src/models/index.js';
import { createApp } from '../src/app.js';
import { ChatManager } from '../src/socket/chatManager.js';
import { FriendInviteManager } from '../src/socket/friendManager.js';
import { ModerationFilter } from '../src/moderation/filter.js';
import { sanitizeInterests } from '../src/utils/interests.js';
import { ANON_COOKIE_NAME, generateAnonId } from '../src/utils/cookies.js';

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

function makeSignedCookie(anonId, secret) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(anonId)
    .digest('base64')
    .replace(/=+$/, '');
  return `${ANON_COOKIE_NAME}=${encodeURIComponent(`s:${anonId}.${sig}`)}`;
}

test('sanitizeInterests enforces max 5 tags, deduplicates, lowercases, and supports Bangla', () => {
  const cleaned = sanitizeInterests([
    '  CSE ',
    'cse',
    'Football!',
    'সংগীত',
    'EEE',
    'Law',
    'ExtraTagIgnored',
  ]);
  assert.deepEqual(cleaned, ['cse', 'football', 'সংগীত', 'eee', 'law']);
});

test('ChatManager prioritizes shared interests and falls back to random after timeout', async () => {
  const cm = new ChatManager({ interestFallbackMs: 60 });
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  const sC = createMockSocket('sC');

  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  cm.registerSocket('uC', sC);

  // uA wants coding, uB wants random -> uA waits for coding first
  await cm.joinRandomQueue('uA', { interests: ['coding'] });
  await cm.joinRandomQueue('uB', { interests: [] });
  assert.equal(cm.activeChats.size, 0);

  // uC wants coding -> uA and uC match immediately on shared interest!
  await cm.joinRandomQueue('uC', { interests: ['Coding', 'music'] });
  assert.equal(cm.activeChats.size, 1);
  const matchedEvent = sA.events.find((e) => e.event === 'chat:matched');
  assert.deepEqual(matchedEvent.payload.sharedInterests, ['coding']);
  assert.equal(cm.userActiveChat.has('uB'), false);

  // Now uD wants rare interest 'astronomy'; after 60ms fallback, uD matches with waiting uB
  const sD = createMockSocket('sD');
  cm.registerSocket('uD', sD);
  await cm.joinRandomQueue('uD', { interests: ['astronomy'] });
  assert.equal(cm.userActiveChat.has('uD'), false);

  await new Promise((r) => setTimeout(r, 110));
  assert.ok(sD.events.some((e) => e.event === 'chat:interest_fallback'));
  assert.ok(cm.userActiveChat.has('uD'));
  assert.ok(cm.userActiveChat.has('uB'));
  cm.clearAllTimers();
});

test('Add Friend unlocks strictly after BOTH users send at least 5 messages each', async () => {
  const cm = new ChatManager();
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');

  for (let i = 1; i <= 5; i += 1) {
    cm.spamTracker.clear();
    cm.sendMessage('uA', `A msg ${i}`);
  }
  for (let i = 1; i <= 4; i += 1) {
    cm.spamTracker.clear();
    cm.sendMessage('uB', `B msg ${i}`);
  }

  // 5 vs 4 -> still locked!
  assert.equal(sA.events.some((e) => e.event === 'friend:unlocked'), false);
  assert.equal(cm.getActiveSession('uA').friendUnlocked, false);

  // B sends 5th message -> unlocked for both!
  cm.spamTracker.clear();
  cm.sendMessage('uB', 'B msg 5');
  assert.equal(cm.getActiveSession('uA').friendUnlocked, true);
  assert.ok(sA.events.some((e) => e.event === 'friend:unlocked'));
  assert.ok(sB.events.some((e) => e.event === 'friend:unlocked'));
});

test('FriendInviteManager enforces authorization, private friend:<id> room, decline, timeout, and moderation', async () => {
  const filter = new ModerationFilter();
  const cm = new ChatManager({
    moderateText: (text) => filter.check(text),
  });

  const friendshipId = '65f000000000000000000001';
  const validFriends = new Map([
    [`uA:${friendshipId}`, 'uB'],
    [`uB:${friendshipId}`, 'uA'],
  ]);

  const fim = new FriendInviteManager({
    chatManager: cm,
    inviteTimeoutMs: 70,
    verifyFriendshipAndUnblocked: async (anonId, fid) => {
      const target = validFriends.get(`${anonId}:${fid}`);
      if (!target) return { ok: false, error: 'Unauthorized friendship.' };
      return { ok: true, friendId: target };
    },
  });

  const sA = createMockSocket('sA');
  const sB1 = createMockSocket('sB1');
  const sB2 = createMockSocket('sB2'); // second tab for uB
  const sIntruder = createMockSocket('sIntruder');

  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB1);
  cm.registerSocket('uB', sB2);
  cm.registerSocket('uIntruder', sIntruder);

  // 1. Intruder cannot send invite using someone else's friendshipId
  const badInvite = await fim.sendInvite('uIntruder', friendshipId);
  assert.equal(badInvite.ok, false);

  // 2. Invite timeout works cleanly
  const timedInvite = await fim.sendInvite('uA', friendshipId);
  assert.equal(timedInvite.ok, true);
  assert.ok(sB1.events.some((e) => e.event === 'friend:invite_received'));
  assert.ok(sB2.events.some((e) => e.event === 'friend:invite_received'));
  await new Promise((r) => setTimeout(r, 110));
  assert.ok(sA.events.some((e) => e.event === 'friend:invite_timeout'));

  // 3. Decline works cleanly
  const decInvite = await fim.sendInvite('uA', friendshipId);
  assert.equal(decInvite.ok, true);
  // Intruder cannot respond to uB's invite
  const intruderResp = await fim.respondToInvite('uIntruder', decInvite.inviteId, true);
  assert.equal(intruderResp.ok, false);
  const declineResp = await fim.respondToInvite('uB', decInvite.inviteId, false);
  assert.equal(declineResp.ok, true);
  assert.ok(sA.events.some((e) => e.event === 'friend:invite_declined'));

  // 4. Accept joins both users (all tabs) into private room friend:<friendshipId>
  const accInvite = await fim.sendInvite('uA', friendshipId);
  const acceptResp = await fim.respondToInvite('uB', accInvite.inviteId, true);
  assert.equal(acceptResp.ok, true);
  assert.equal(acceptResp.roomName, `friend:${friendshipId}`);
  assert.ok(sA.rooms.has(`friend:${friendshipId}`));
  assert.ok(sB1.rooms.has(`friend:${friendshipId}`));
  assert.ok(sB2.rooms.has(`friend:${friendshipId}`));

  // 5. Moderation filter also runs inside friend chats
  const modBlock = cm.sendMessage('uA', 'f.u.c.k');
  assert.equal(modBlock.ok, false);
  assert.equal(modBlock.moderated, true);

  // 6. One active chat at a time: uA cannot join random queue while in friend chat
  const doubleChat = await cm.joinRandomQueue('uA');
  assert.equal(doubleChat.status, 'already_in_chat');

  fim.clearAllTimers();
  cm.clearAllTimers();
});

test(
  'Live MongoDB Friends API lists anonymous labels, enforces ownership, and handles remove/block',
  { skip: !env.mongodbUri },
  async () => {
    await connectDatabase(env.mongodbUri);

    const uA = generateAnonId();
    const uB = generateAnonId();
    const uC = generateAnonId();
    let friendshipId = null;

    try {
      await AnonUser.create([
        { anonId: uA, gateVerified: true, ageConfirmed: true },
        { anonId: uB, gateVerified: true, ageConfirmed: true },
        { anonId: uC, gateVerified: true, ageConfirmed: true },
      ]);

      const pair = Friendship.makePair(uA, uB);
      const doc = await Friendship.create({
        ...pair,
        requestedBy: uA,
        status: 'accepted',
        acceptedAt: new Date(),
      });
      friendshipId = String(doc._id);

      const cm = new ChatManager();
      cm.registerSocket(uB, createMockSocket('sB'));

      const app = createApp({ getChatManager: () => cm });
      const cookieA = makeSignedCookie(uA, env.cookieSecret);
      const cookieB = makeSignedCookie(uB, env.cookieSecret);
      const cookieC = makeSignedCookie(uC, env.cookieSecret);

      // 1. uA sees uB as online with anonymous label, canRename=true, and NO raw anonId leaked
      const listRes = await request(app).get('/api/friends').set('Cookie', cookieA);
      assert.equal(listRes.status, 200);
      assert.equal(listRes.body.friends.length, 1);
      assert.equal(listRes.body.friends[0].friendshipId, friendshipId);
      assert.equal(listRes.body.friends[0].online, true);
      assert.equal(listRes.body.friends[0].canRename, true);
      assert.match(listRes.body.friends[0].label, /^WUBian #[A-F0-9]{4}$/);
      assert.equal(JSON.stringify(listRes.body).includes(uB), false);

      // 2. uA can rename friend ONCE; second rename returns 409; uB still sees default label & canRename=true
      const rename1 = await request(app)
        .post(`/api/friends/${friendshipId}/rename`)
        .set('Cookie', cookieA)
        .send({ name: 'CSE Buddy' });
      assert.equal(rename1.status, 200);
      assert.equal(rename1.body.label, 'CSE Buddy');
      assert.equal(rename1.body.canRename, false);

      const rename2 = await request(app)
        .post(`/api/friends/${friendshipId}/rename`)
        .set('Cookie', cookieA)
        .send({ name: 'Second Try' });
      assert.equal(rename2.status, 409);

      const listAfterA = await request(app).get('/api/friends').set('Cookie', cookieA);
      assert.equal(listAfterA.body.friends[0].label, 'CSE Buddy');
      assert.equal(listAfterA.body.friends[0].canRename, false);

      const listAfterB = await request(app).get('/api/friends').set('Cookie', cookieB);
      assert.match(listAfterB.body.friends[0].label, /^WUBian #[A-F0-9]{4}$/);
      assert.equal(listAfterB.body.friends[0].canRename, true);

      // 3. Unrelated user uC cannot rename, remove, or block uA-uB's friendship
      const unauthRename = await request(app)
        .post(`/api/friends/${friendshipId}/rename`)
        .set('Cookie', cookieC)
        .send({ name: 'Hacker' });
      assert.equal(unauthRename.status, 404);

      const unauthRes = await request(app)
        .post(`/api/friends/${friendshipId}/remove`)
        .set('Cookie', cookieC);
      assert.equal(unauthRes.status, 404);

      // 4. uA blocks friend -> creates Block & deletes Friendship
      const blockRes = await request(app)
        .post(`/api/friends/${friendshipId}/block`)
        .set('Cookie', cookieA);
      assert.equal(blockRes.status, 200);
      assert.equal(blockRes.body.blocked, true);

      assert.equal(Boolean(await Friendship.exists({ _id: doc._id })), false);
      assert.equal(Boolean(await Block.exists({ blockerId: uA, blockedId: uB })), true);
    } finally {
      if (friendshipId) await Friendship.deleteMany({ _id: friendshipId });
      await Block.deleteMany({ blockerId: { $in: [uA, uB, uC] } });
      await AnonUser.deleteMany({ anonId: { $in: [uA, uB, uC] } });
      await disconnectDatabase();
    }
  }
);
