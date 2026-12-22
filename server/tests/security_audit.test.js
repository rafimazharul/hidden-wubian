import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { io as createClientSocket } from 'socket.io-client';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import {
  AdminAuditLog,
  AnonUser,
  Block,
  Friendship,
  PeriodStats,
  Report,
  ensureSiteConfig,
} from '../src/models/index.js';
import { AUDIT_LOG_RETENTION_DAYS } from '../src/models/AdminAuditLog.js';
import { createApp } from '../src/app.js';
import { AdminAuthManager } from '../src/middleware/adminAuth.js';
import { resetNewIdentityRateLimit } from '../src/middleware/anonIdentity.js';
import { createSocketServer } from '../src/socket/index.js';
import { SocketEventRateLimiter } from '../src/socket/rateLimiter.js';
import { getClientIpFromHeaders } from '../src/utils/clientIp.js';
import { clearAllCaches } from '../src/services/cacheService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('getClientIpFromHeaders accurately handles Vercel->Render 2-hop proxy and resists XFF spoofing', () => {
  // Spoofed leftmost header + real client + Vercel egress IP
  const vercelIp = getClientIpFromHeaders(
    {
      'x-vercel-id': 'iad1::abc123',
      'x-forwarded-for': '9.9.9.9, 203.0.113.42, 76.76.21.21',
    },
    '10.0.0.1'
  );
  assert.equal(vercelIp, '203.0.113.42');

  // Direct Render 1-hop connection (no Vercel header): uses rightmost trusted hop
  const directIp = getClientIpFromHeaders(
    {
      'x-forwarded-for': '9.9.9.9, 198.51.100.77',
    },
    '10.0.0.1'
  );
  assert.equal(directIp, '198.51.100.77');

  // No XFF header -> fallback socket IP
  assert.equal(getClientIpFromHeaders({}, '127.0.0.1'), '127.0.0.1');
});

test('AdminAuthManager uses per-IP lockout so attackers cannot DoS the real admin from another IP', async () => {
  const hash = await bcrypt.hash('StrongAdminPass!2026', 10);
  const auth = new AdminAuthManager({
    adminEmail: 'admin@wub.edu.bd',
    adminPasswordHash: hash,
    maxFailedLogins: 5,
    lockoutMs: 60 * 1000,
  });

  // Attacker IP fails 5 times -> locked out
  for (let i = 0; i < 4; i += 1) {
    const r = await auth.verifyCredentials('admin@wub.edu.bd', 'wrong', '192.0.2.10');
    assert.equal(r.status, 401);
  }
  const locked = await auth.verifyCredentials('admin@wub.edu.bd', 'wrong', '192.0.2.10');
  assert.equal(locked.status, 429);
  assert.equal(locked.locked, true);

  // Real admin from a different IP can still log in cleanly!
  const realAdmin = await auth.verifyCredentials(
    'admin@wub.edu.bd',
    'StrongAdminPass!2026',
    '203.0.113.55'
  );
  assert.equal(realAdmin.ok, true);
  assert.ok(realAdmin.session.csrfToken);
});

test('Express enforces Origin check on mutations, pre-bcrypt admin login rate limit, minimal health, and overload shedding', async () => {
  const hash = await bcrypt.hash('PreBcryptTestPass!9', 8);
  const auth = new AdminAuthManager({
    adminEmail: 'admin@wub.edu.bd',
    adminPasswordHash: hash,
  });

  const app = createApp({
    adminAuthManager: auth,
    adminLoginRateLimitMax: 2,
    getLiveMetrics: () => ({ onlineUsers: 5, waitingUsers: 2, activeChats: 1 }),
  });

  // 1. Minimal /api/health hides internal memory, uptime, waitingUsers, activeChats
  const healthRes = await request(app).get('/api/health');
  assert.equal(healthRes.body.service, 'hidden-wubian');
  assert.equal(healthRes.body.live.onlineUsers, 5);
  assert.equal('memoryMB' in healthRes.body, false);
  assert.equal('uptimeSeconds' in healthRes.body, false);
  assert.equal('waitingUsers' in healthRes.body.live, false);

  // 2. Untrusted Origin on state-changing API mutation is blocked with 403
  const badOrigin = await request(app)
    .post('/api/safety/block')
    .set('Origin', 'https://evil-attacker.example')
    .send({});
  assert.equal(badOrigin.status, 403);

  // 3. Pre-bcrypt rate limit caps rapid /api/admin/login requests with 429
  await request(app).post('/api/admin/login').send({ email: 'a@b.com', password: 'x' });
  await request(app).post('/api/admin/login').send({ email: 'a@b.com', password: 'x' });
  const thirdLogin = await request(app)
    .post('/api/admin/login')
    .send({ email: 'a@b.com', password: 'x' });
  assert.equal(thirdLogin.status, 429);

  // 4. Memory overload shedding returns 503 with Retry-After on public routes, keeping /api/health alive
  const overloadedApp = createApp({ maxRssBytes: 1 });
  const shedRes = await request(overloadedApp).get('/api/site-info');
  assert.equal(shedRes.status, 503);
  assert.equal(shedRes.body.overloaded, true);
  assert.equal(shedRes.headers['retry-after'], '10');

  const healthStillUp = await request(overloadedApp).get('/api/health');
  assert.notEqual(healthStillUp.body.overloaded, true);
});

test('Database schemas define 180-day AuditLog TTL and compound performance indexes', () => {
  const auditTtl = AdminAuditLog.schema
    .indexes()
    .find(([fields, opts]) => fields.createdAt === 1 && opts.expireAfterSeconds);
  assert.ok(auditTtl, 'Expected TTL index on AdminAuditLog.createdAt');
  assert.equal(auditTtl[1].expireAfterSeconds, AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60);

  assert.ok(
    Block.schema.indexes().some(([f]) => f.blockedId === 1 && f.blockerId === 1),
    'Expected reverse compound index on Block'
  );
  assert.ok(
    Report.schema.indexes().some(([f]) => f.reporterId === 1 && f.chatSessionId === 1),
    'Expected duplicate-check compound index on Report'
  );
  assert.ok(
    Friendship.schema.indexes().some(([f]) => f.status === 1 && f.userA === 1),
    'Expected status+userA compound index on Friendship'
  );
  assert.ok(
    AnonUser.schema.indexes().some(([f]) => f.banned === 1 && f.bannedAt === -1),
    'Expected banned+bannedAt compound index on AnonUser'
  );
  assert.ok(
    PeriodStats.schema.indexes().some(([f]) => f.periodType === 1 && f.periodKey === -1),
    'Expected periodType+periodKey compound index on PeriodStats'
  );
});

test('Vercel config includes defense-in-depth security headers alongside existing rewrites', () => {
  const vercelPath = path.resolve(__dirname, '../../client/vercel.json');
  const cfg = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
  const globalRule = cfg.headers.find((h) => h.source === '/(.*)');
  assert.ok(globalRule, 'Expected global /(.*) security header rule in client/vercel.json');
  const headerKeys = globalRule.headers.map((h) => h.key.toLowerCase());
  for (const required of [
    'x-content-type-options',
    'x-frame-options',
    'referrer-policy',
    'permissions-policy',
    'strict-transport-security',
  ]) {
    assert.ok(headerKeys.includes(required), `Missing Vercel security header: ${required}`);
  }
  const permHeader = globalRule.headers.find((h) => h.key.toLowerCase() === 'permissions-policy');
  assert.ok(
    permHeader && permHeader.value.includes('microphone=(self)'),
    'Expected microphone=(self) for Push-to-Talk voice'
  );
});

test('SocketEventRateLimiter enforces sliding-window limits per event', () => {
  const limiter = new SocketEventRateLimiter({
    'chat:message': { max: 3, windowMs: 1000 },
  });
  const t0 = 10_000;
  assert.equal(limiter.allow('chat:message', t0), true);
  assert.equal(limiter.allow('chat:message', t0 + 100), true);
  assert.equal(limiter.allow('chat:message', t0 + 200), true);
  assert.equal(limiter.allow('chat:message', t0 + 300), false);
  // After window slides past t0, allowed again
  assert.equal(limiter.allow('chat:message', t0 + 1050), true);
});

test('Local Socket.IO server enforces per-IP connection cap and supports clean reconnection', async () => {
  const httpServer = http.createServer();
  const socketSrv = createSocketServer(httpServer, {
    maxSocketsPerIp: 2,
    maxTotalSockets: 4,
    onlineCountDebounceMs: 0,
  });

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const url = `http://127.0.0.1:${port}`;

  const connectOne = () =>
    new Promise((resolve, reject) => {
      const sock = createClientSocket(url, {
        transports: ['websocket'],
        reconnection: false,
      });
      sock.once('connect', () => resolve(sock));
      sock.once('connect_error', (err) => {
        sock.close();
        reject(err);
      });
    });

  let s1;
  let s2;
  let s3;
  try {
    s1 = await connectOne();
    s2 = await connectOne();

    // 3rd concurrent socket from same IP must be rejected by maxSocketsPerIp=2
    await assert.rejects(() => connectOne(), /Too many concurrent connections/i);

    // After s1 disconnects, a new socket reconnects cleanly
    s1.disconnect();
    await new Promise((r) => setTimeout(r, 80));
    s3 = await connectOne();
    assert.equal(s3.connected, true);
  } finally {
    s1?.close();
    s2?.close();
    s3?.close();
    socketSrv.clearAllTimers();
    await new Promise((resolve) => socketSrv.io.close(resolve));
    httpServer.close();
  }
});

test(
  'Live MongoDB cookie-less AnonUser creation rate limiter stops DB flood while allowing returning cookie users',
  { skip: !env.mongodbUri },
  async () => {
    await connectDatabase(env.mongodbUri);
    clearAllCaches();
    resetNewIdentityRateLimit();

    const createdAnonCookies = [];
    try {
      await ensureSiteConfig({
        campusQuestion: env.defaultCampusQuestion,
        campusAnswer: env.defaultCampusAnswer,
      });

      const app = createApp({ maxNewIdentitiesPerIp: 2 });

      // 1st and 2nd cookie-less requests succeed and issue signed cookies
      const r1 = await request(app).get('/api/gate/status');
      assert.equal(r1.status, 200);
      const cookie1 = r1.headers['set-cookie']?.[0]?.split(';')[0];
      assert.ok(cookie1);
      createdAnonCookies.push(cookie1);

      const r2 = await request(app).get('/api/gate/status');
      assert.equal(r2.status, 200);
      const cookie2 = r2.headers['set-cookie']?.[0]?.split(';')[0];
      assert.ok(cookie2);
      createdAnonCookies.push(cookie2);

      // 3rd cookie-less request from same IP is blocked with 429 (prevents M0 storage flood)
      const r3 = await request(app).get('/api/gate/status');
      assert.equal(r3.status, 429);
      assert.ok(r3.headers['retry-after']);

      // Returning user WITH valid cookie is NOT blocked!
      const returning = await request(app).get('/api/gate/status').set('Cookie', cookie1);
      assert.equal(returning.status, 200);
    } finally {
      // Clean up the 2 test AnonUser docs created above
      const ids = createdAnonCookies
        .map((c) => {
          const decoded = decodeURIComponent(c.split('=')[1] || '');
          const match = decoded.match(/^s:([^.]+)\./);
          return match ? match[1] : null;
        })
        .filter(Boolean);
      if (ids.length) {
        await AnonUser.deleteMany({ anonId: { $in: ids } });
      }
      resetNewIdentityRateLimit();
      clearAllCaches();
      await disconnectDatabase();
    }
  }
);
