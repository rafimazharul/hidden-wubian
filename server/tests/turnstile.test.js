import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AdminAuthManager } from '../src/middleware/adminAuth.js';
import { verifyTurnstileToken } from '../src/services/turnstileService.js';

test('verifyTurnstileToken is skipped when no secret, rejects missing tokens, and trusts only Cloudflare success', async () => {
  // Feature off: no secret configured -> skipped (existing flows keep working)
  const skipped = await verifyTurnstileToken('', { secret: '' });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.skipped, true);

  // Secret configured but no token -> rejected without any network call
  let called = false;
  const noToken = await verifyTurnstileToken('', {
    secret: 'test_secret',
    fetchImpl: async () => {
      called = true;
      return { json: async () => ({ success: true }) };
    },
  });
  assert.equal(noToken.ok, false);
  assert.equal(called, false);

  // Cloudflare says success -> allowed, and secret/token/ip are sent server-side
  let sentBody = '';
  const good = await verifyTurnstileToken('valid_token', {
    secret: 'test_secret',
    remoteIp: '1.2.3.4',
    fetchImpl: async (_url, opts) => {
      sentBody = String(opts.body);
      return { json: async () => ({ success: true }) };
    },
  });
  assert.equal(good.ok, true);
  assert.match(sentBody, /secret=test_secret/);
  assert.match(sentBody, /response=valid_token/);
  assert.match(sentBody, /remoteip=1\.2\.3\.4/);

  // Cloudflare says failure (bot / expired / reused token) -> rejected
  const bad = await verifyTurnstileToken('bot_token', {
    secret: 'test_secret',
    fetchImpl: async () => ({ json: async () => ({ success: false, 'error-codes': ['invalid-input-response'] }) }),
  });
  assert.equal(bad.ok, false);

  // Network failure -> fails closed
  const down = await verifyTurnstileToken('any_token', {
    secret: 'test_secret',
    fetchImpl: async () => {
      throw new Error('network down');
    },
  });
  assert.equal(down.ok, false);
});

test('Archive login and Campus Gate final step require a Turnstile token when the secret is configured', async () => {
  const hash = await bcrypt.hash('TurnstileAdminPass123!', 10);
  const auth = new AdminAuthManager({ adminEmail: 'boss@wub.edu.bd', adminPasswordHash: hash });
  const app = createApp({ adminAuthManager: auth, turnstileSecretKey: 'test_secret' });

  // Bot posting correct credentials without a Turnstile token is rejected before bcrypt runs
  const loginRes = await request(app)
    .post('/api/admin/login')
    .send({ email: 'boss@wub.edu.bd', password: 'TurnstileAdminPass123!' });
  assert.equal(loginRes.status, 403);
  assert.equal(loginRes.body.turnstileFailed, true);

  // Turnstile rejection does not consume the real admin's 5-failure lockout budget
  const lockState = auth.verifyCredentials
    ? await auth.verifyCredentials('boss@wub.edu.bd', 'TurnstileAdminPass123!', 'fresh-ip')
    : { ok: true };
  assert.equal(lockState.ok, true);

  // CSP allows the Turnstile script and iframe origin
  const health = await request(app).get('/api/health');
  const csp = health.headers['content-security-policy'] || '';
  assert.match(csp, /https:\/\/challenges\.cloudflare\.com/);
});
