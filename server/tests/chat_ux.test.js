import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ALLOWED_REACTIONS, ChatManager } from '../src/socket/chatManager.js';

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

test('CSP security header allows Google Fonts stylesheets and font files', async () => {
  const app = createApp();
  const res = await request(app).get('/api/health');
  const csp = res.headers['content-security-policy'] || '';
  assert.match(csp, /https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /https:\/\/fonts\.gstatic\.com/);
});

test('Replies resolve strictly from server-generated message IDs within the same chat', async () => {
  const cm = new ChatManager();
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  const sC = createMockSocket('sC');
  const sD = createMockSocket('sD');

  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  cm.registerSocket('uC', sC);
  cm.registerSocket('uD', sD);

  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');
  await cm.joinRandomQueue('uC');
  await cm.joinRandomQueue('uD');

  const orig = cm.sendMessage('uA', 'First message in chat 1');
  const otherChatMsg = cm.sendMessage('uC', 'Secret message in chat 2');

  // Valid reply inside chat 1 resolves authoritative quote for both viewers
  const replyRes = cm.sendMessage('uB', 'Replying to you!', { replyToId: orig.message.id });
  assert.equal(replyRes.ok, true);

  const aReceived = sA.events.filter((e) => e.event === 'chat:message').at(-1);
  assert.equal(aReceived.payload.replyTo.id, orig.message.id);
  assert.equal(aReceived.payload.replyTo.sender, 'me');
  assert.equal(aReceived.payload.replyTo.text, 'First message in chat 1');

  const bReceived = sB.events.filter((e) => e.event === 'chat:message').at(-1);
  assert.equal(bReceived.payload.replyTo.sender, 'partner');

  // Cross-chat reply ID is ignored (never leaks another chat's message!)
  const crossRes = cm.sendMessage('uA', 'Trying cross chat reply', {
    replyToId: otherChatMsg.message.id,
  });
  assert.equal(crossRes.ok, true);
  const aCross = sA.events.filter((e) => e.event === 'chat:message').at(-1);
  assert.equal(aCross.payload.replyTo, null);

  // Empty reply is rejected and never counts as a message
  const emptyReply = cm.sendMessage('uA', '   ', { replyToId: orig.message.id });
  assert.equal(emptyReply.ok, false);
});

test('Reactions enforce allowed emoji, 1 per user per message, toggle removal, chat ownership, and never unlock Add Friend', async () => {
  const cm = new ChatManager();
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  const sOutsider = createMockSocket('sOutsider');

  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  cm.registerSocket('uOutsider', sOutsider);

  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');

  const msg = cm.sendMessage('uA', 'React to this!');
  const msgId = msg.message.id;

  // Reject unsupported emoji
  assert.equal(cm.toggleReaction('uB', msgId, '🚀').ok, false);

  // Reject outsider not in the chat
  assert.equal(cm.toggleReaction('uOutsider', msgId, '💚').ok, false);

  // Reject unknown message ID
  assert.equal(cm.toggleReaction('uB', 'nonexistent_id', '💚').ok, false);

  // Allowed emoji list matches 6 glossy reactions (starting with green heart)
  assert.deepEqual(ALLOWED_REACTIONS, ['💚', '😂', '😮', '😢', '😡', '👍']);

  // uB reacts with 💚
  const r1 = cm.toggleReaction('uB', msgId, '💚');
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.reactions, [{ emoji: '💚', count: 1, byMe: true }]);

  // uA also reacts with 💚 -> count becomes 2
  const r2 = cm.toggleReaction('uA', msgId, '💚');
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.reactions, [{ emoji: '💚', count: 2, byMe: true }]);

  // uB changes reaction to 😂 -> strictly 1 reaction per user per message (replaces 💚)
  const r3 = cm.toggleReaction('uB', msgId, '😂');
  assert.equal(r3.ok, true);
  assert.equal(r3.reactions.length, 2);
  assert.ok(r3.reactions.some((r) => r.emoji === '😂' && r.count === 1 && r.byMe === true));
  assert.ok(r3.reactions.some((r) => r.emoji === '💚' && r.count === 1 && r.byMe === false));

  // uB taps 😂 again -> removes uB's reaction completely
  const r4 = cm.toggleReaction('uB', msgId, '😂');
  assert.equal(r4.ok, true);
  assert.deepEqual(r4.reactions, [{ emoji: '💚', count: 1, byMe: false }]);

  // Reactions NEVER count toward the 5-message friend unlock
  const session = cm.getActiveSession('uA');
  assert.equal(session.messageCounts.uA, 1);
  assert.equal(session.messageCounts.uB, 0);
  assert.equal(session.friendUnlocked, false);

  // Reconnect resume preserves reactions
  const sB2 = createMockSocket('sB2');
  cm.registerSocket('uB', sB2);
  const resumed = sB2.events.find((e) => e.event === 'chat:resumed');
  assert.deepEqual(resumed.payload.messages[0].reactions, [{ emoji: '💚', count: 1, byMe: false }]);
});

test('Seen receipts notify partner, reject marking own messages, and survive reconnect', async () => {
  const cm = new ChatManager();
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');

  const msg = cm.sendMessage('uA', 'Hey, did you see this?');
  assert.equal(msg.ok, true);

  // Sender cannot mark their own message as seen
  assert.equal(cm.markSeen('uA', msg.message.id).ok, false);

  // Unknown message ID is rejected
  assert.equal(cm.markSeen('uB', 'missing_id').ok, false);

  // Partner marks uA's message as seen -> uA receives chat:seen event
  const seenRes = cm.markSeen('uB', msg.message.id);
  assert.equal(seenRes.ok, true);
  assert.equal(seenRes.lastSeenMessageId, msg.message.id);

  const seenEvent = sA.events.find((e) => e.event === 'chat:seen');
  assert.ok(seenEvent);
  assert.equal(seenEvent.payload.lastSeenMessageId, msg.message.id);

  // Reconnecting uA receives partnerLastSeenMessageId in chat:resumed
  const sA2 = createMockSocket('sA2');
  cm.registerSocket('uA', sA2);
  const resumed = sA2.events.find((e) => e.event === 'chat:resumed');
  assert.equal(resumed.payload.partnerLastSeenMessageId, msg.message.id);
});

test('Message editing enforces ownership, moderation, never increments friend count, and survives reconnect', async () => {
  const cm = new ChatManager({
    moderateText: (text) =>
      text.toLowerCase().includes('badword') ? { blocked: true, match: 'badword' } : { blocked: false },
  });
  const sA = createMockSocket('sA');
  const sB = createMockSocket('sB');
  cm.registerSocket('uA', sA);
  cm.registerSocket('uB', sB);
  await cm.joinRandomQueue('uA');
  await cm.joinRandomQueue('uB');

  const sent = cm.sendMessage('uA', 'Helo WUB!');
  assert.equal(sent.ok, true);
  const msgId = sent.message.id;

  // Partner cannot edit uA's message
  const forged = cm.editMessage('uB', msgId, 'Hacked text');
  assert.equal(forged.ok, false);

  // Empty edit is rejected
  assert.equal(cm.editMessage('uA', msgId, '   ').ok, false);

  // Offensive edit is blocked by moderation filter
  const moderated = cm.editMessage('uA', msgId, 'some badword here');
  assert.equal(moderated.ok, false);
  assert.equal(moderated.moderated, true);

  // Valid edit updates message for both users & marks edited: true
  const edited = cm.editMessage('uA', msgId, 'Hello WUB!');
  assert.equal(edited.ok, true);
  assert.equal(edited.text, 'Hello WUB!');
  assert.equal(edited.edited, true);

  const aEditEvent = sA.events.find((e) => e.event === 'chat:message_edited');
  const bEditEvent = sB.events.find((e) => e.event === 'chat:message_edited');
  assert.ok(aEditEvent && bEditEvent);
  assert.equal(bEditEvent.payload.text, 'Hello WUB!');
  assert.equal(bEditEvent.payload.edited, true);

  // Editing must NEVER increment messageCounts toward the 5-message friend unlock
  const session = cm.getActiveSession('uA');
  assert.equal(session.messageCounts.uA, 1);

  // Reconnect resume preserves edited text and edited flag
  const sB2 = createMockSocket('sB2');
  cm.registerSocket('uB', sB2);
  const resumed = sB2.events.find((e) => e.event === 'chat:resumed');
  assert.equal(resumed.payload.messages[0].text, 'Hello WUB!');
  assert.equal(resumed.payload.messages[0].edited, true);
});
