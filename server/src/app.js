import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { getDatabaseState } from './db/connect.js';
import { getCachedSiteConfig } from './services/cacheService.js';
import { getClientIp } from './utils/clientIp.js';
import { createGateRouter } from './routes/gate.js';
import { createSafetyRouter } from './routes/safety.js';
import { createFriendsRouter } from './routes/friends.js';
import { createFeedbackRouter } from './routes/feedback.js';
import { createAdminRouter } from './routes/admin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIST_DIR = path.resolve(__dirname, '../../client/dist');
// Graceful overload threshold for Render 512 MB free RAM ceiling
const DEFAULT_MAX_RSS_BYTES = 440 * 1024 * 1024;

export function createApp({
  getLiveMetrics,
  getChatManager,
  getFriendInviteManager,
  kickBannedUser,
  adminAuthManager,
  gateRateLimitMax,
  reportRateLimitMax,
  feedbackRateLimitMax,
  adminLoginRateLimitMax,
  maxNewIdentitiesPerIp,
  turnstileSecretKey = env.turnstileSecretKey,
  maxRssBytes = DEFAULT_MAX_RSS_BYTES,
} = {}) {
  const app = express();

  // Render runs behind a reverse proxy; trust the first proxy for Secure cookies & IP rate limits
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  if (Number.isInteger(maxNewIdentitiesPerIp)) {
    app.set('maxNewIdentitiesPerIp', maxNewIdentitiesPerIp);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          // Allow the tiny FOUC-prevention inline color-scheme script in index.html
          scriptSrc: ["'self'", "'unsafe-inline'", 'https://challenges.cloudflare.com'],
          frameSrc: ["'self'", 'https://challenges.cloudflare.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'https://challenges.cloudflare.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  // Strict CORS locked exclusively to configured Vercel/dev origin(s)
  const allowedOriginSet = new Set(env.allowedOrigins);
  const isOriginAllowed = (origin, req) => {
    const normalized = String(origin || '').replace(/\/+$/, '');
    if (!normalized) return true;
    if (allowedOriginSet.has(normalized)) return true;
    // Allow same-origin requests (e.g. local Express serving dist or matching Host)
    const host = req.get('host');
    if (host && (normalized === `https://${host}` || normalized === `http://${host}`)) {
      return true;
    }
    return false;
  };

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOriginSet.has(normalized)) {
        res.setHeader('Access-Control-Allow-Origin', normalized);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-CSRF-Token');
        res.setHeader('Vary', 'Origin');
      }
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  // Block cross-origin state-changing API mutations from untrusted origins (CSRF defense-in-depth)
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && !isOriginAllowed(origin, req)) {
        return res.status(403).json({ error: 'Origin not allowed.' });
      }
    }
    return next();
  });

  // Ensure private/app/admin/API routes always carry X-Robots-Tag: noindex, nofollow
  app.use((req, res, next) => {
    const p = req.path;
    if (
      p.startsWith('/api') ||
      p === '/chat' ||
      p === '/friends' ||
      p === '/gate' ||
      p === '/archive' ||
      p.startsWith('/archive/')
    ) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    return next();
  });

  // Compress HTTP responses to stay well within Render's 5 GB/month free bandwidth
  app.use(compression());
  app.use(express.json({ limit: '16kb' }));
  app.use(cookieParser(env.cookieSecret));

  // General API rate limit (uses Vercel->Render safe client IP)
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    keyGenerator: (req) => getClientIp(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
  });
  app.use('/api', apiLimiter);

  // Graceful memory overload shedding for Render 512 MB free tier (keeps /api/health & /api/admin reachable)
  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path.startsWith('/admin')) {
      return next();
    }
    if (maxRssBytes > 0 && process.memoryUsage().rss > maxRssBytes) {
      res.set('Retry-After', '10');
      return res.status(503).json({
        error: 'Server is currently busy. Please retry in a few seconds.',
        overloaded: true,
      });
    }
    return next();
  });

  // Minimal public health check endpoint (used by Render & monitoring without leaking internals)
  app.get('/api/health', (_req, res) => {
    const db = getDatabaseState();
    const live = typeof getLiveMetrics === 'function' ? getLiveMetrics() : { onlineUsers: 0 };

    res.status(db.connected ? 200 : 503).json({
      ok: db.connected,
      service: 'hidden-wubian',
      database: {
        connected: db.connected,
      },
      live: {
        onlineUsers: typeof live?.onlineUsers === 'number' ? live.onlineUsers : 0,
      },
    });
  });

  // Public site info (cached 60s; never leaks campusAnswerHash or blockedWords)
  app.get('/api/site-info', async (_req, res, next) => {
    try {
      const db = getDatabaseState();
      if (!db.connected) {
        return res.status(503).json({ error: 'Database unavailable' });
      }
      const config = await getCachedSiteConfig();

      return res.json({
        maintenanceMode: Boolean(config?.maintenanceMode),
        maintenanceMessage: config?.maintenanceMessage || '',
        announcement: config?.announcement || '',
        voiceEnabled: config?.voiceEnabled !== false,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Campus gate & anonymous identity routes
  app.use('/api/gate', createGateRouter({ gateRateLimitMax, turnstileSecretKey }));

  // Report & block safety routes
  app.use('/api/safety', createSafetyRouter({ getChatManager, reportRateLimitMax }));

  // Friends routes
  app.use('/api/friends', createFriendsRouter({ getChatManager, getFriendInviteManager }));

  // Public anonymous user feedback route
  app.use('/api/feedback', createFeedbackRouter({ feedbackRateLimitMax }));

  // Hidden Admin API (all routes protected by session auth + CSRF)
  app.use(
    '/api/admin',
    createAdminRouter({
      getChatManager,
      getFriendInviteManager,
      kickBannedUser,
      authManager: adminAuthManager,
      loginRateLimitMax: adminLoginRateLimitMax,
      turnstileSecretKey,
    })
  );

  // 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Serve built React app locally when client/dist exists (in production, Vercel serves frontend)
  if (fs.existsSync(CLIENT_DIST_DIR)) {
    app.use(
      express.static(CLIENT_DIST_DIR, {
        index: 'index.html',
        maxAge: env.isProd ? '7d' : 0,
      })
    );

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/socket.io')) return next();
      const notFoundPath = path.join(CLIENT_DIST_DIR, '404.html');
      if (fs.existsSync(notFoundPath)) {
        return res.status(404).sendFile(notFoundPath);
      }
      return res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
    });
  }

  // Centralized error handler (never expose stack traces or secrets)
  app.use((err, _req, res, _next) => {
    console.error(`[HTTP] Error: ${err?.message || 'Internal error'}`);
    const status = err?.status && Number.isInteger(err.status) ? err.status : 500;
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong on the server.' : err.message,
    });
  });

  return app;
}
