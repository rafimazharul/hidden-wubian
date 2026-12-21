import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase, getDatabaseState } from '../src/db/connect.js';
import {
  AnonUser,
  SiteConfig,
  Block,
  Friendship,
  Report,
  ReportEvidence,
  DailyStats,
  PeriodStats,
  AdminAuditLog,
  ensureSiteConfig,
  hashCampusAnswer,
  verifyCampusAnswer,
} from '../src/models/index.js';
import { createApp } from '../src/app.js';
import { getDayKey, getIsoWeekKey, getMonthKey } from '../src/utils/dateKey.js';

const app = createApp({ getLiveMetrics: () => ({ onlineUsers: 3 }) });

test('campus answer hashing is salted, case-insensitive, and never matches plaintext directly', async () => {
  const hash = await hashCampusAnswer('  WUB  ');
  assert.ok(hash.startsWith('$2'));
  assert.notEqual(hash, 'wub');
  assert.equal(await verifyCampusAnswer('wub', hash), true);
  assert.equal(await verifyCampusAnswer('  WUB ', hash), true);
  assert.equal(await verifyCampusAnswer('other', hash), false);
});

test('ReportEvidence defines 30-day TTL index and rejects more than 20 messages', async () => {
  const indexes = ReportEvidence.schema.indexes();
  const ttlIndex = indexes.find(([fields]) => fields.expiresAt === 1);
  assert.ok(ttlIndex, 'Expected expiresAt TTL index on ReportEvidence schema');
  assert.equal(ttlIndex[1].expireAfterSeconds, 0);

  const tooMany = Array.from({ length: 21 }, (_, i) => ({
    senderRole: i % 2 === 0 ? 'reporter' : 'reported',
    text: `msg ${i}`,
    sentAt: new Date(),
  }));

  const doc = new ReportEvidence({
    reportId: new mongoose.Types.ObjectId(),
    messages: tooMany,
    expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
  });
  await assert.rejects(() => doc.validate(), /20 messages/);
});

test('Block, Friendship, AnonUser, DailyStats, and PeriodStats schemas enforce constraints and indexes', async () => {
  const blockUnique = Block.schema
    .indexes()
    .find(([fields, opts]) => fields.blockerId === 1 && fields.blockedId === 1 && opts.unique);
  assert.ok(blockUnique, 'Expected unique compound index on Block');

  const pairA = Friendship.makePair('u9', 'u2');
  const pairB = Friendship.makePair('u2', 'u9');
  assert.equal(pairA.pairKey, 'u2:u9');
  assert.equal(pairB.pairKey, 'u2:u9');

  const invalidReport = new Report({
    reporterId: 'a',
    reportedId: 'b',
    chatType: 'random',
    reason: 'not_a_real_reason',
    evidenceExpiresAt: new Date(),
  });
  await assert.rejects(() => invalidReport.validate());

  const validDaily = new DailyStats({ date: '2026-12-21', visits: 10, uniqueVisitors: 4 });
  await validDaily.validate();

  const invalidDaily = new DailyStats({ date: '21-12-2026' });
  await assert.rejects(() => invalidDaily.validate());

  const validPeriod = new PeriodStats({ periodKey: 'week:2026-W51', periodType: 'week' });
  await validPeriod.validate();

  const validAudit = new AdminAuditLog({ action: 'UPDATE_QUESTION', details: 'Changed question' });
  await validAudit.validate();

  const validAnon = new AnonUser({ anonId: 'anon_test_123' });
  await validAnon.validate();
});

test('dateKey helpers format Asia/Dhaka day, ISO week, and month keys', () => {
  const sampleDate = new Date('2026-12-21T14:00:00Z');
  assert.equal(getDayKey(sampleDate), '2026-12-21');
  assert.equal(getMonthKey(sampleDate), '2026-12');
  assert.match(getIsoWeekKey(sampleDate), /^\d{4}-W\d{2}$/);
});

test('GET /api/health returns security headers and hides x-powered-by', async () => {
  const res = await request(app).get('/api/health');
  // Without MONGODB_URI connected during offline unit test, health returns 503 with structured JSON
  assert.ok(res.status === 200 || res.status === 503);
  assert.equal(res.body.service, 'hidden-wubian');
  assert.equal(res.body.live.onlineUsers, 3);
  assert.ok(res.headers['x-content-type-options']);
  assert.equal(res.headers['x-powered-by'], undefined);
});

test('unknown /api routes return JSON 404', async () => {
  const res = await request(app).get('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'API route not found');
});

test(
  'live MongoDB integration (runs automatically when MONGODB_URI is set in .env)',
  { skip: !env.mongodbUri },
  async () => {
    await connectDatabase(env.mongodbUri);
    try {
      assert.equal(getDatabaseState().connected, true);
      const cfg = await ensureSiteConfig({
        campusQuestion: env.defaultCampusQuestion,
        campusAnswer: env.defaultCampusAnswer,
      });
      assert.ok(cfg.campusQuestion);
      assert.ok(cfg.campusAnswerHash.startsWith('$2'));

      const healthRes = await request(app).get('/api/health');
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.body.ok, true);

      const infoRes = await request(app).get('/api/site-info');
      assert.equal(infoRes.status, 200);
      assert.equal('campusAnswerHash' in infoRes.body, false);
      assert.equal('blockedWords' in infoRes.body, false);
    } finally {
      await disconnectDatabase();
    }
  }
);
