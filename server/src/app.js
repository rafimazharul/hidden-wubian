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
import { SiteConfig } from './models/index.js';
import { createGateRouter } from './routes/gate.js';
import { createSafetyRouter } from './routes/safety.js';
import { createFriendsRouter } from './routes/friends.js';
import { createAdminRouter } from './routes/admin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIST_DIR = path.resolve(__dirname, '../../client/dist');

export function createApp({
  getLiveMetrics,
  getChatManager,
  getFriendInviteManager,
  kickBannedUser,
  adminAuthManager,
  gateRateLimitMax,
  reportRateLimitMax,
} = {}) {
  const app = express();

  // Render runs behind a reverse proxy; trust the first proxy for Secure cookies & IP rate limits
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          // Allow the tiny FOUC-prevention inline color-scheme script in index.html
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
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

  // General API rate limit
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
  });
  app.use('/api', apiLimiter);

  // Health check endpoint (used by Render & local verification)
  app.get('/api/health', (_req, res) => {
    const db = getDatabaseState();
    const mem = process.memoryUsage();
    const live = typeof getLiveMetrics === 'function' ? getLiveMetrics() : { onlineUsers: 0 };

    res.status(db.connected ? 200 : 503).json({
      ok: db.connected,
      service: 'hidden-wubian',
      phase: 6,
      environment: env.nodeEnv,
      uptimeSeconds: Math.floor(process.uptime()),
      database: {
        status: db.status,
        connected: db.connected,
      },
      memoryMB: {
        rss: Math.round(mem.rss / (1024 * 1024)),
        heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
      },
      live,
    });
  });

  // Public site info (announcement, maintenance status — never leaks campusAnswerHash or blockedWords)
  app.get('/api/site-info', async (_req, res, next) => {
    try {
      const db = getDatabaseState();
      if (!db.connected) {
        return res.status(503).json({ error: 'Database unavailable' });
      }
      const config = await SiteConfig.findById('global')
        .select('maintenanceMode maintenanceMessage announcement -_id')
        .lean();

      return res.json({
        maintenanceMode: Boolean(config?.maintenanceMode),
        maintenanceMessage: config?.maintenanceMessage || '',
        announcement: config?.announcement || '',
      });
    } catch (err) {
      return next(err);
    }
  });

  // Campus gate & anonymous identity routes
  app.use('/api/gate', createGateRouter({ gateRateLimitMax }));

  // Report & block safety routes
  app.use('/api/safety', createSafetyRouter({ getChatManager, reportRateLimitMax }));

  // Friends routes
  app.use('/api/friends', createFriendsRouter({ getChatManager, getFriendInviteManager }));

  // Hidden Admin API (all routes protected by session auth + CSRF)
  app.use(
    '/api/admin',
    createAdminRouter({
      getChatManager,
      getFriendInviteManager,
      kickBannedUser,
      authManager: adminAuthManager,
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
