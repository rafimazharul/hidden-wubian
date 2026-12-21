import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { generateAnonId } from '../src/utils/cookies.js';
import { createSocketToken, verifySocketToken } from '../src/utils/socketToken.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

test('Short-lived HMAC socket token validates authentic tokens and rejects expired or tampered ones', () => {
  const secret = 'phase6_socket_token_secret_123456';
  const id = generateAnonId();

  const token = createSocketToken(id, { secret, ttlSeconds: 60 });
  assert.equal(verifySocketToken(token, { secret }), id);

  // Tampered signature rejected
  assert.equal(verifySocketToken(`${token}x`, { secret }), null);

  // Wrong secret rejected
  assert.equal(verifySocketToken(token, { secret: 'wrong_secret' }), null);

  // Expired token rejected
  const expired = createSocketToken(id, { secret, ttlSeconds: -5 });
  assert.equal(verifySocketToken(expired, { secret }), null);
});

test('CORS allows configured origin only and blocks untrusted origins', async () => {
  const app = createApp();
  const allowedOrigin = env.allowedOrigins[0];

  const okRes = await request(app).get('/api/health').set('Origin', allowedOrigin);
  assert.equal(okRes.headers['access-control-allow-origin'], allowedOrigin);
  assert.equal(okRes.headers['access-control-allow-credentials'], 'true');

  const blockedRes = await request(app)
    .get('/api/health')
    .set('Origin', 'https://evil-site.example');
  assert.equal(blockedRes.headers['access-control-allow-origin'], undefined);
});

test('Express sets X-Robots-Tag: noindex, nofollow on API, chat, friends, gate, and archive routes', async () => {
  const app = createApp();
  for (const route of ['/api/health', '/chat', '/friends', '/gate', '/archive', '/archive/dashboard']) {
    const res = await request(app).get(route);
    assert.equal(
      res.headers['x-robots-tag'],
      'noindex, nofollow',
      `Expected X-Robots-Tag on ${route}`
    );
  }
});

test('Prerendered SEO build outputs valid static HTML, unique metadata, JSON-LD, sitemap, robots.txt, and noindex app shell', () => {
  assert.equal(fs.existsSync(CLIENT_DIST), true, 'Run npm run build before running Phase 6 SEO tests');

  const publicFiles = [
    { file: 'index.html', canonical: 'https://hiddenwubian.vercel.app/', expectJsonLd: true },
    { file: 'about/index.html', canonical: 'https://hiddenwubian.vercel.app/about', expectJsonLd: true },
    { file: 'rules/index.html', canonical: 'https://hiddenwubian.vercel.app/rules', expectJsonLd: false },
    { file: 'privacy/index.html', canonical: 'https://hiddenwubian.vercel.app/privacy', expectJsonLd: false },
  ];

  const titles = new Set();
  const descriptions = new Set();

  for (const item of publicFiles) {
    const fullPath = path.join(CLIENT_DIST, item.file);
    assert.equal(fs.existsSync(fullPath), true, `Missing prerendered file: ${item.file}`);
    const html = fs.readFileSync(fullPath, 'utf8');

    // Readable static content without JS + exactly one <h1>
    const h1Matches = html.match(/<h1[\s>]/g) || [];
    assert.equal(h1Matches.length, 1, `Expected exactly one <h1> in ${item.file}`);
    assert.equal(html.includes('<!--app-html-->'), false);
    assert.equal(html.includes('<!--app-head-->'), false);

    // Unique title & meta description
    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    const descMatch = html.match(/<meta name="description" content="([^"]+)"/);
    assert.ok(titleMatch, `Missing <title> in ${item.file}`);
    assert.ok(descMatch, `Missing meta description in ${item.file}`);
    titles.add(titleMatch[1]);
    descriptions.add(descMatch[1]);

    // Canonical, lang, OG, Twitter, robots index
    assert.match(html, /<html lang="en"/);
    assert.ok(html.includes(`<link rel="canonical" href="${item.canonical}"`), `Bad canonical in ${item.file}`);
    assert.ok(html.includes('name="robots" content="index, follow"'));
    assert.ok(html.includes('property="og:image" content="https://hiddenwubian.vercel.app/og-image.png"'));
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));

    if (item.expectJsonLd) {
      assert.ok(html.includes('"@type":"WebSite"'));
      assert.ok(html.includes('"name":"Hidden WUBian"'));
    }
  }

  assert.equal(titles.size, publicFiles.length, 'Each public page must have a unique <title>');
  assert.equal(descriptions.size, publicFiles.length, 'Each public page must have a unique meta description');

  // Private SPA shells & custom 404 page must exist and be noindex
  for (const priv of [
    'app.html',
    'gate/index.html',
    'chat/index.html',
    'friends/index.html',
    'archive/index.html',
    'archive/dashboard/index.html',
    '404.html',
  ]) {
    const html = fs.readFileSync(path.join(CLIENT_DIST, priv), 'utf8');
    assert.ok(html.includes('name="robots" content="noindex, nofollow"'), `Expected noindex in ${priv}`);
  }
  const notFoundPage = fs.readFileSync(path.join(CLIENT_DIST, '404.html'), 'utf8');
  assert.ok(notFoundPage.includes('404'), 'Expected custom 404 markup in 404.html');

  // robots.txt and sitemap.xml must NOT mention /archive
  const robotsTxt = fs.readFileSync(path.join(CLIENT_DIST, 'robots.txt'), 'utf8');
  assert.equal(robotsTxt.toLowerCase().includes('archive'), false);
  assert.ok(robotsTxt.includes('Sitemap: https://hiddenwubian.vercel.app/sitemap.xml'));

  const sitemapXml = fs.readFileSync(path.join(CLIENT_DIST, 'sitemap.xml'), 'utf8');
  assert.equal(sitemapXml.toLowerCase().includes('archive'), false);
  assert.equal(sitemapXml.includes('/chat'), false);
  assert.equal(sitemapXml.includes('/friends'), false);
  assert.ok(sitemapXml.includes('https://hiddenwubian.vercel.app/'));
  assert.ok(sitemapXml.includes('https://hiddenwubian.vercel.app/about'));
  assert.ok(sitemapXml.includes('https://hiddenwubian.vercel.app/rules'));
  assert.ok(sitemapXml.includes('https://hiddenwubian.vercel.app/privacy'));

  // Original share image, favicon, and manifest exist
  for (const asset of ['og-image.png', 'favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'site.webmanifest']) {
    assert.equal(fs.existsSync(path.join(CLIENT_DIST, asset)), true, `Missing asset: ${asset}`);
  }
});
