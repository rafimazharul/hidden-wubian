import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PAGE_SIZE,
  STRANGER_TTL_MS,
  makeFriendChatKey,
  makeStrangerChatKey,
  sanitizeMessageForStorage,
} from '../../client/src/storage/chatHistoryDb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('On-device chat history sanitizer keeps replies and reactions and strips audio/extra fields', () => {
  const key = makeStrangerChatKey('abc123');
  assert.equal(key, 'stranger:abc123');
  assert.equal(makeFriendChatKey('fid999'), 'friend:fid999');
  assert.equal(STRANGER_TTL_MS, 24 * 60 * 60 * 1000);
  assert.equal(DEFAULT_PAGE_SIZE, 30);

  const sanitized = sanitizeMessageForStorage(
    key,
    {
      id: 'm1',
      sender: 'me',
      text: 'Hello WUBian!',
      sentAt: '2026-12-22T12:00:00.000Z',
      replyTo: { id: 'm0', sender: 'partner', text: 'Hi there' },
      reactions: [{ emoji: '💚', count: 1, byMe: true }],
      // Attempted audio/blob/extra fields must never be persisted
      audioBlob: new Uint8Array([1, 2, 3]),
      mediaStream: { active: true },
    },
    1001
  );

  assert.equal(sanitized.uid, 'stranger:abc123:m1');
  assert.equal(sanitized.text, 'Hello WUBian!');
  assert.deepEqual(sanitized.replyTo, { id: 'm0', sender: 'partner', text: 'Hi there' });
  assert.deepEqual(sanitized.reactions, [{ emoji: '💚', count: 1, byMe: true }]);
  assert.equal('audioBlob' in sanitized, false);
  assert.equal('mediaStream' in sanitized, false);
});

test('Prerendered Privacy Policy HTML includes required on-device storage and no-audio notices', () => {
  const privacyHtmlPath = path.resolve(__dirname, '../../client/dist/privacy/index.html');
  if (!fs.existsSync(privacyHtmlPath)) return;
  const html = fs.readFileSync(privacyHtmlPath, 'utf8');
  assert.match(html, /Chats are saved only on this device\. Clearing browser data deletes them\./);
  assert.match(html, /never record, save, or store any audio/i);
});
