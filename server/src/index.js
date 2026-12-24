import http from 'node:http';
import { env, validateProductionEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './db/connect.js';
import { ensureSiteConfig } from './models/index.js';
import { loadModerationWordsFromDb } from './moderation/service.js';
import { createApp } from './app.js';
import { createSocketServer } from './socket/index.js';

async function start() {
  validateProductionEnv();

  if (!env.mongodbUri) {
    console.error(
      '[BOOT] MONGODB_URI is missing. Copy .env.example to .env and add your MongoDB Atlas M0 connection string.'
    );
    process.exit(1);
  }

  await connectDatabase(env.mongodbUri);
  await ensureSiteConfig({
    campusQuestion: env.defaultCampusQuestion,
    campusAnswer: env.defaultCampusAnswer,
  });
  await loadModerationWordsFromDb();

  let liveMetricsGetter = () => ({ onlineUsers: 0 });
  let chatManagerRef = null;
  let friendInviteManagerRef = null;
  let kickBannedUserRef = null;
  const app = createApp({
    getLiveMetrics: () => liveMetricsGetter(),
    getChatManager: () => chatManagerRef,
    getFriendInviteManager: () => friendInviteManagerRef,
    kickBannedUser: (anonId) => kickBannedUserRef?.(anonId),
  });

  const httpServer = http.createServer(app);
  // Protect against Slowloris / stalled connections while keeping Render reverse-proxy keep-alive healthy
  httpServer.headersTimeout = 15 * 1000;
  httpServer.requestTimeout = 30 * 1000;
  httpServer.keepAliveTimeout = 65 * 1000;

  const {
    io,
    chatManager,
    friendInviteManager,
    kickBannedUser,
    clearAllTimers,
    getLiveMetrics,
  } = createSocketServer(httpServer);
  liveMetricsGetter = getLiveMetrics;
  chatManagerRef = chatManager;
  friendInviteManagerRef = friendInviteManager;
  kickBannedUserRef = kickBannedUser;

  httpServer.listen(env.port, () => {
    console.log(`[SERVER] Hidden WUBian listening on http://localhost:${env.port} (${env.nodeEnv})`);
    console.log(
      `[ADMIN] Config check: hasEmail=${Boolean(env.adminEmail)}, hasHash=${Boolean(env.adminPasswordHash)}, validBcryptPrefix=${env.adminPasswordHash.startsWith('$2')}`
    );
    console.log(
      `[VOICE] TURN check: meteredConfigured=${Boolean(env.meteredDomain && env.meteredApiKey)}`
    );
    console.log(
      `[SECURITY] Turnstile check: turnstileConfigured=${Boolean(env.turnstileSecretKey)}`
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SERVER] Received ${signal}, shutting down cleanly...`);
    clearAllTimers();
    io.close();
    httpServer.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    console.error(
      `[PROCESS] Unhandled rejection: ${reason instanceof Error ? reason.message : 'Unknown rejection'}`
    );
  });
  process.on('uncaughtException', (err) => {
    console.error(`[PROCESS] Uncaught exception: ${err?.message || 'Unknown error'}`);
    void shutdown('uncaughtException');
  });
}

start().catch((err) => {
  console.error(`[BOOT] Failed to start server: ${err?.message || 'Unknown error'}`);
  process.exit(1);
});
