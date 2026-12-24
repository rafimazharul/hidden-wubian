import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { DailyStats, Friendship } from '../models/index.js';
import { readSignedAnonIdFromCookieHeader } from '../utils/cookies.js';
import { verifySocketToken } from '../utils/socketToken.js';
import { getDayKey } from '../utils/dateKey.js';
import { getClientIpFromHeaders } from '../utils/clientIp.js';
import {
  canUserRenameFriend,
  getFriendLabelForUser,
} from '../utils/friendLabel.js';
import {
  getCachedAreBlocked,
  getCachedSiteConfig,
  getCachedUserStatus,
  pruneExpiredCaches,
} from '../services/cacheService.js';
import { getIceServers } from '../services/iceService.js';
import { recordChatStarted } from '../services/statsService.js';
import {
  checkMessageModeration,
  getActiveRestriction,
  recordModerationViolation,
} from '../moderation/service.js';
import {
  ChatManager,
  MAX_FRIEND_REQUESTS_PER_CHAT,
  MIN_MESSAGES_FOR_FRIEND,
} from './chatManager.js';
import { FriendInviteManager } from './friendManager.js';
import { DEFAULT_SOCKET_EVENT_LIMITS, SocketEventRateLimiter } from './rateLimiter.js';

const DEFAULT_MAX_TOTAL_SOCKETS = 400;
const DEFAULT_MAX_SOCKETS_PER_IP = 12;
const DEFAULT_MAX_SOCKETS_PER_USER = 4;
const DEFAULT_MAX_RSS_BYTES = 440 * 1024 * 1024;
const ONLINE_COUNT_DEBOUNCE_MS = 2000;

async function checkBlockedPair(userA, userB) {
  return getCachedAreBlocked(userA, userB);
}

async function verifyFriendshipAndUnblocked(anonId, friendshipId) {
  if (!mongoose.isValidObjectId(friendshipId)) {
    return { ok: false, error: 'Invalid friendship.' };
  }
  const doc = await Friendship.findById(friendshipId).lean();
  if (!doc || doc.status !== 'accepted') {
    return { ok: false, error: 'Friendship does not exist.' };
  }
  if (doc.userA !== anonId && doc.userB !== anonId) {
    return { ok: false, error: 'Unauthorized friendship access.' };
  }
  const friendId = doc.userA === anonId ? doc.userB : doc.userA;
  const blocked = await checkBlockedPair(anonId, friendId);
  if (blocked) {
    return { ok: false, error: 'Cannot chat with a blocked user.' };
  }
  return { ok: true, friendId, friendship: doc };
}

export function createSocketServer(
  httpServer,
  {
    chatManager: customChatManager,
    maxTotalSockets = DEFAULT_MAX_TOTAL_SOCKETS,
    maxSocketsPerIp = DEFAULT_MAX_SOCKETS_PER_IP,
    maxSocketsPerUser = DEFAULT_MAX_SOCKETS_PER_USER,
    maxRssBytes = DEFAULT_MAX_RSS_BYTES,
    onlineCountDebounceMs = ONLINE_COUNT_DEBOUNCE_MS,
  } = {}
) {
  const allowedOriginSet = new Set(env.allowedOrigins);
  // ip -> count of active sockets (prevents single-IP connection flooding)
  const socketsPerIp = new Map();
  let totalSocketCount = 0;
  let onlineBroadcastTimer = null;

  const cachePruneTimer = setInterval(() => {
    pruneExpiredCaches();
  }, 60 * 1000);
  cachePruneTimer.unref?.();

  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        // Allow same-origin / server-to-server / no-Origin tools, and strictly lock browser origins to Vercel/dev
        if (!origin || allowedOriginSet.has(origin.replace(/\/+$/, ''))) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  let chatManager;

  const notifyFriendsPresence = async (anonId) => {
    try {
      const friendships = await Friendship.find({
        status: 'accepted',
        $or: [{ userA: anonId }, { userB: anonId }],
      })
        .select('_id userA userB')
        .lean();

      if (!friendships.length) return;
      const online = chatManager.isUserOnline(anonId);
      const inChat = chatManager.userActiveChat.has(anonId);

      for (const doc of friendships) {
        const friendId = doc.userA === anonId ? doc.userB : doc.userA;
        chatManager.emitToUser(friendId, 'friend:presence', {
          friendshipId: String(doc._id),
          online,
          inChat,
        });
      }
    } catch {
      // Presence notification is best-effort
    }
  };

  chatManager =
    customChatManager ||
    new ChatManager({
      areBlocked: checkBlockedPair,
      onChatStarted: (type) => recordChatStarted(type),
      onPresenceChange: notifyFriendsPresence,
      moderateText: (text) => checkMessageModeration(text),
    });

  const friendInviteManager = new FriendInviteManager({
    chatManager,
    verifyFriendshipAndUnblocked,
  });

  const broadcastOnlineCount = () => {
    if (onlineCountDebounceMs <= 0) {
      io.emit('online:count', { count: chatManager.getOnlineUserCount() });
      return;
    }
    if (onlineBroadcastTimer) return;
    onlineBroadcastTimer = setTimeout(() => {
      onlineBroadcastTimer = null;
      io.emit('online:count', { count: chatManager.getOnlineUserCount() });
    }, onlineCountDebounceMs);
    onlineBroadcastTimer.unref?.();
  };

  // Authenticate socket via short-lived HMAC token (Vercel -> Render) OR signed HttpOnly cookie (same-origin)
  // Also enforces global, per-IP, per-user connection limits & memory overload protection
  io.use(async (socket, next) => {
    try {
      if (maxRssBytes > 0 && process.memoryUsage().rss > maxRssBytes) {
        return next(new Error('Server is temporarily at capacity. Please retry shortly.'));
      }

      if (totalSocketCount >= maxTotalSockets) {
        return next(new Error('Chat server is full right now. Please retry shortly.'));
      }

      const clientIp = getClientIpFromHeaders(
        socket.handshake.headers,
        socket.handshake.address || 'unknown'
      );
      const currentIpCount = socketsPerIp.get(clientIp) || 0;
      if (currentIpCount >= maxSocketsPerIp) {
        return next(new Error('Too many concurrent connections from your network.'));
      }

      const authToken = socket.handshake.auth?.token;
      const tokenAnonId = verifySocketToken(authToken);
      const cookieAnonId = readSignedAnonIdFromCookieHeader(socket.handshake.headers.cookie);
      const anonId = tokenAnonId || cookieAnonId;

      if (anonId) {
        const existingTabs = chatManager.userSockets.get(anonId)?.size || 0;
        if (existingTabs >= maxSocketsPerUser) {
          return next(new Error('Too many open chat tabs for this browser session.'));
        }
      }

      socket.data.clientIp = clientIp;
      socket.data.anonId = anonId;
      socket.data.verified = false;
      socket.data.banned = false;

      if (!anonId) {
        return next();
      }

      // Use short-lived caches (30s user, 60s siteConfig) to avoid hammering Atlas M0 on reconnect spikes
      const [user, config] = await Promise.all([
        getCachedUserStatus(anonId),
        getCachedSiteConfig(),
      ]);

      if (!user) return next();

      socket.data.banned = Boolean(user.banned);
      socket.data.banReason = user.banReason || '';
      socket.data.maintenanceMode = Boolean(config?.maintenanceMode);
      socket.data.maintenanceMessage = config?.maintenanceMessage || '';

      if (user.gateVerified && user.ageConfirmed && !user.banned && !config?.maintenanceMode) {
        socket.data.verified = true;
      }

      return next();
    } catch (err) {
      console.error(`[SOCKET] Handshake auth error: ${err?.message}`);
      return next();
    }
  });

  io.on('connection', (socket) => {
    const { anonId, verified, clientIp } = socket.data;
    totalSocketCount += 1;
    socketsPerIp.set(clientIp || 'unknown', (socketsPerIp.get(clientIp || 'unknown') || 0) + 1);

    const eventLimiter = new SocketEventRateLimiter(DEFAULT_SOCKET_EVENT_LIMITS);
    const checkEventRate = (eventName, ack, silent = false) => {
      if (eventLimiter.allow(eventName)) return true;
      if (!silent) {
        ack?.({
          ok: false,
          rateLimited: true,
          error: 'Too many actions too quickly. Please slow down.',
        });
      }
      return false;
    };

    if (verified && anonId) {
      chatManager.registerSocket(anonId, socket);
      socket.emit('online:count', { count: chatManager.getOnlineUserCount() });
      broadcastOnlineCount();
    } else {
      socket.emit('online:count', { count: chatManager.getOnlineUserCount() });
    }

    const ensureAllowed = async (ack) => {
      if (!socket.data.verified || !socket.data.anonId) {
        const msg = socket.data.banned
          ? 'Your session is banned from Hidden WUBian.'
          : socket.data.maintenanceMode
            ? socket.data.maintenanceMessage || 'Site is under maintenance.'
            : 'Please complete the campus gate first.';
        ack?.({
          ok: false,
          error: msg,
          requiresGate: !socket.data.banned && !socket.data.maintenanceMode,
        });
        return false;
      }
      return true;
    };

    const ensureNotRestrictedOrMaintenance = async (ack) => {
      const [user, config] = await Promise.all([
        getCachedUserStatus(anonId),
        getCachedSiteConfig(),
      ]);

      if (config?.maintenanceMode) {
        ack?.({ ok: false, error: config.maintenanceMessage || 'Site is under maintenance.' });
        return false;
      }
      if (user?.banned) {
        socket.data.verified = false;
        socket.data.banned = true;
        ack?.({ ok: false, error: 'Your session has been banned.' });
        return false;
      }

      const restriction = await getActiveRestriction(anonId);
      if (restriction.restricted) {
        const mins = Math.max(1, Math.ceil(restriction.remainingSeconds / 60));
        ack?.({
          ok: false,
          restricted: true,
          restrictedUntil: restriction.restrictedUntil,
          error: `Chat is temporarily restricted for ~${mins} minute(s) due to moderation violations.`,
        });
        return false;
      }
      return true;
    };

    socket.on('chat:find', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('chat:find', ack)) return;
      try {
        if (!(await ensureNotRestrictedOrMaintenance(ack))) return;
        const interests = Array.isArray(payload?.interests) ? payload.interests : [];
        const result = await chatManager.joinRandomQueue(anonId, { interests });
        ack?.({ ok: true, status: result.status, interests: result.interests || [] });
      } catch (err) {
        console.error(`[SOCKET] chat:find error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not start matching. Please try again.' });
      }
    });

    socket.on('chat:cancel', async (_payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      chatManager.leaveQueue(anonId);
      ack?.({ ok: true });
    });

    const notifyPartnerRestricted = (restrictedUntil, fallbackMinutes = null) => {
      if (!restrictedUntil) return;
      const activeSession = chatManager.getActiveSession(anonId);
      if (!activeSession) return;
      const partnerId = chatManager.getPartnerId(activeSession, anonId);
      const mins =
        typeof fallbackMinutes === 'number' && fallbackMinutes > 0
          ? fallbackMinutes
          : Math.max(1, Math.ceil((new Date(restrictedUntil).getTime() - Date.now()) / 60000));
      chatManager.emitToUser(partnerId, 'chat:partner_restricted', {
        chatId: activeSession.id,
        restrictedUntil,
        minutes: mins,
      });
    };

    socket.on('chat:message', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('chat:message', ack)) return;

      const restriction = await getActiveRestriction(anonId);
      if (restriction.restricted) {
        const mins = Math.max(1, Math.ceil(restriction.remainingSeconds / 60));
        notifyPartnerRestricted(restriction.restrictedUntil, mins);
        ack?.({
          ok: false,
          restricted: true,
          restrictedUntil: restriction.restrictedUntil,
          error: `You are temporarily restricted from sending messages (~${mins} minute(s) remaining).`,
        });
        return;
      }

      const text = typeof payload === 'object' && payload !== null ? payload.text : '';
      const replyToId =
        typeof payload === 'object' && payload !== null && typeof payload.replyToId === 'string'
          ? payload.replyToId
          : null;
      const result = chatManager.sendMessage(anonId, text, { replyToId });
      if (!result.ok) {
        if (result.moderated) {
          const violation = await recordModerationViolation(anonId);
          notifyPartnerRestricted(violation.restrictedUntil);
          ack?.({
            ok: false,
            moderated: true,
            strikes: violation.strikes,
            restrictedUntil: violation.restrictedUntil,
            error: violation.warning,
          });
          return;
        }
        ack?.({ ok: false, error: result.error, rateLimited: Boolean(result.rateLimited) });
        return;
      }
      ack?.({ ok: true, id: result.message.id });
    });

    socket.on('chat:edit', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('chat:edit', ack)) return;

      const restriction = await getActiveRestriction(anonId);
      if (restriction.restricted) {
        const mins = Math.max(1, Math.ceil(restriction.remainingSeconds / 60));
        notifyPartnerRestricted(restriction.restrictedUntil, mins);
        ack?.({
          ok: false,
          restricted: true,
          restrictedUntil: restriction.restrictedUntil,
          error: `You are temporarily restricted from editing messages (~${mins} minute(s) remaining).`,
        });
        return;
      }

      const messageId = typeof payload === 'object' && payload !== null ? payload.messageId : '';
      const text = typeof payload === 'object' && payload !== null ? payload.text : '';
      const result = chatManager.editMessage(anonId, messageId, text);
      if (!result.ok) {
        if (result.moderated) {
          const violation = await recordModerationViolation(anonId);
          notifyPartnerRestricted(violation.restrictedUntil);
          ack?.({
            ok: false,
            moderated: true,
            strikes: violation.strikes,
            restrictedUntil: violation.restrictedUntil,
            error: violation.warning,
          });
          return;
        }
        ack?.({ ok: false, error: result.error });
        return;
      }
      ack?.({
        ok: true,
        messageId: result.messageId,
        text: result.text,
        edited: true,
        editedAt: result.editedAt,
      });
    });

    socket.on('chat:react', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('chat:react', ack)) return;
      const messageId = typeof payload === 'object' && payload !== null ? payload.messageId : '';
      const emoji = typeof payload === 'object' && payload !== null ? payload.emoji : '';
      const result = chatManager.toggleReaction(anonId, messageId, emoji);
      ack?.(result);
    });

    socket.on('chat:typing', async (payload) => {
      if (!socket.data.verified || !anonId) return;
      if (!checkEventRate('chat:typing', null, true)) return;
      const isTyping = Boolean(payload && payload.isTyping);
      chatManager.setTyping(anonId, isTyping);
    });

    socket.on('chat:seen', (payload) => {
      if (!socket.data.verified || !anonId) return;
      if (!checkEventRate('chat:seen', null, true)) return;
      const messageId =
        typeof payload === 'object' && payload !== null ? payload.messageId : '';
      chatManager.markSeen(anonId, messageId);
    });

    socket.on('chat:end', async (_payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      chatManager.endChat(anonId, 'ended');
      ack?.({ ok: true });
    });

    socket.on('chat:next', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('chat:next', ack)) return;
      try {
        if (!(await ensureNotRestrictedOrMaintenance(ack))) return;
        // If only 2 users are online on the entire site, Next cannot find another partner
        if (chatManager.userActiveChat.has(anonId) && chatManager.getOnlineUserCount() <= 2) {
          ack?.({
            ok: false,
            onlyTwoUsers: true,
            error:
              'There are only 2 users online on the site right now. You can only end this chat.',
          });
          return;
        }
        const interests = Array.isArray(payload?.interests) ? payload.interests : [];
        const result = await chatManager.nextChat(anonId, { interests });
        ack?.({ ok: true, status: result.status, interests: result.interests || [] });
      } catch (err) {
        console.error(`[SOCKET] chat:next error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not find next match. Please try again.' });
      }
    });

    // In-chat Add Friend request (server enforces 5+ messages each in the same conversation)
    socket.on('friend:request', async (_payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('friend:request', ack)) return;
      try {
        const session = chatManager.getActiveSession(anonId);
        if (!session || session.type !== 'random') {
          ack?.({ ok: false, error: 'Add Friend is only available inside an active random chat.' });
          return;
        }

        const partnerId = chatManager.getPartnerId(session, anonId);
        const myCount = session.messageCounts[anonId] || 0;
        const partnerCount = session.messageCounts[partnerId] || 0;

        if (myCount < MIN_MESSAGES_FOR_FRIEND || partnerCount < MIN_MESSAGES_FOR_FRIEND) {
          ack?.({
            ok: false,
            error: `Both people must send at least ${MIN_MESSAGES_FOR_FRIEND} messages each before adding as friend.`,
          });
          return;
        }

        if (await checkBlockedPair(anonId, partnerId)) {
          ack?.({ ok: false, error: 'Cannot add a blocked user as friend.' });
          return;
        }

        const pair = Friendship.makePair(anonId, partnerId);
        const existing = await Friendship.findOne({ pairKey: pair.pairKey });

        if (existing && existing.status === 'accepted') {
          session.friendAccepted = true;
          session.friendshipId = String(existing._id);
          ack?.({
            ok: true,
            status: 'friends',
            friendshipId: String(existing._id),
            label: getFriendLabelForUser(existing, anonId),
            canRename: canUserRenameFriend(existing, anonId),
          });
          return;
        }

        // If partner already sent a pending request, accept mutually right away!
        if (existing && existing.status === 'pending' && existing.requestedBy === partnerId) {
          existing.status = 'accepted';
          existing.acceptedAt = new Date();
          await existing.save();

          session.friendAccepted = true;
          session.friendRequestBy = null;
          session.friendshipId = String(existing._id);
          void DailyStats.updateOne(
            { date: getDayKey() },
            { $inc: { friendshipsCreated: 1 } },
            { upsert: true }
          ).catch(() => {});

          chatManager.emitToUser(anonId, 'friend:accepted', {
            chatId: session.id,
            friendshipId: String(existing._id),
            label: getFriendLabelForUser(existing, anonId),
            canRename: canUserRenameFriend(existing, anonId),
          });
          chatManager.emitToUser(partnerId, 'friend:accepted', {
            chatId: session.id,
            friendshipId: String(existing._id),
            label: getFriendLabelForUser(existing, partnerId),
            canRename: canUserRenameFriend(existing, partnerId),
          });
          chatManager.emitToUser(anonId, 'friend:list_updated', {});
          chatManager.emitToUser(partnerId, 'friend:list_updated', {});
          ack?.({
            ok: true,
            status: 'friends',
            friendshipId: String(existing._id),
            label: getFriendLabelForUser(existing, anonId),
            canRename: canUserRenameFriend(existing, anonId),
          });
          return;
        }

        if (session.friendRequestBy === anonId) {
          ack?.({ ok: false, error: 'Friend request already sent. Waiting for partner.' });
          return;
        }

        const usedFriendRequests = session.friendRequestCounts?.[anonId] || 0;
        if (usedFriendRequests >= MAX_FRIEND_REQUESTS_PER_CHAT) {
          ack?.({
            ok: false,
            limitReached: true,
            error: `You can send at most ${MAX_FRIEND_REQUESTS_PER_CHAT} friend requests in a chat.`,
          });
          return;
        }
        if (!session.friendRequestCounts) session.friendRequestCounts = {};
        session.friendRequestCounts[anonId] = usedFriendRequests + 1;

        const savedDoc = await Friendship.findOneAndUpdate(
          { pairKey: pair.pairKey },
          {
            $set: {
              ...pair,
              status: 'pending',
              requestedBy: anonId,
            },
          },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        ).lean();

        session.friendRequestBy = anonId;
        session.friendshipId = String(savedDoc._id);
        const senderLabel = getFriendLabelForUser(savedDoc, anonId);
        const senderCanRename = canUserRenameFriend(savedDoc, anonId);
        chatManager.emitToUser(anonId, 'friend:request_sent', {
          chatId: session.id,
          friendshipId: String(savedDoc._id),
          label: senderLabel,
          canRename: senderCanRename,
        });
        chatManager.emitToUser(partnerId, 'friend:request_received', {
          chatId: session.id,
          friendshipId: String(savedDoc._id),
        });
        ack?.({
          ok: true,
          status: 'sent',
          friendshipId: String(savedDoc._id),
          label: senderLabel,
          canRename: senderCanRename,
        });
      } catch (err) {
        console.error(`[SOCKET] friend:request error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not send friend request.' });
      }
    });

    // Accept or decline an in-chat friend request
    socket.on('friend:request_respond', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('friend:request_respond', ack)) return;
      try {
        const accept = Boolean(payload && payload.accept);
        const session = chatManager.getActiveSession(anonId);
        if (!session || session.type !== 'random') {
          ack?.({ ok: false, error: 'No active chat found.' });
          return;
        }

        const partnerId = chatManager.getPartnerId(session, anonId);
        const pair = Friendship.makePair(anonId, partnerId);
        const existing = await Friendship.findOne({ pairKey: pair.pairKey });

        if (!existing || existing.status !== 'pending' || existing.requestedBy !== partnerId) {
          ack?.({ ok: false, error: 'No incoming friend request found.' });
          return;
        }

        if (!accept) {
          await Friendship.deleteOne({ _id: existing._id });
          session.friendRequestBy = null;
          chatManager.emitToUser(partnerId, 'friend:request_declined', { chatId: session.id });
          chatManager.emitToUser(anonId, 'friend:request_declined', { chatId: session.id });
          ack?.({ ok: true, accepted: false });
          return;
        }

        if (await checkBlockedPair(anonId, partnerId)) {
          ack?.({ ok: false, error: 'Cannot accept friend request from a blocked user.' });
          return;
        }

        existing.status = 'accepted';
        existing.acceptedAt = new Date();
        await existing.save();

        session.friendAccepted = true;
        session.friendRequestBy = null;
        session.friendshipId = String(existing._id);

        void DailyStats.updateOne(
          { date: getDayKey() },
          { $inc: { friendshipsCreated: 1 } },
          { upsert: true }
        ).catch(() => {});

        chatManager.emitToUser(anonId, 'friend:accepted', {
          chatId: session.id,
          friendshipId: String(existing._id),
          label: getFriendLabelForUser(existing, anonId),
          canRename: canUserRenameFriend(existing, anonId),
        });
        chatManager.emitToUser(partnerId, 'friend:accepted', {
          chatId: session.id,
          friendshipId: String(existing._id),
          label: getFriendLabelForUser(existing, partnerId),
          canRename: canUserRenameFriend(existing, partnerId),
        });
        chatManager.emitToUser(anonId, 'friend:list_updated', {});
        chatManager.emitToUser(partnerId, 'friend:list_updated', {});
        ack?.({
          ok: true,
          accepted: true,
          friendshipId: String(existing._id),
          label: getFriendLabelForUser(existing, anonId),
          canRename: canUserRenameFriend(existing, anonId),
        });
      } catch (err) {
        console.error(`[SOCKET] friend:request_respond error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not respond to friend request.' });
      }
    });

    // Friend chat invite -> private room friend:<friendshipId>
    socket.on('friend:invite', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('friend:invite', ack)) return;
      try {
        if (!(await ensureNotRestrictedOrMaintenance(ack))) return;
        const friendshipId = typeof payload === 'object' ? payload?.friendshipId : '';
        const result = await friendInviteManager.sendInvite(anonId, friendshipId);
        ack?.(result);
      } catch (err) {
        console.error(`[SOCKET] friend:invite error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not send chat invite.' });
      }
    });

    socket.on('friend:invite_respond', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('friend:invite_respond', ack)) return;
      try {
        const inviteId = typeof payload === 'object' ? String(payload?.inviteId || '') : '';
        const accept = Boolean(payload && payload.accept);
        if (accept && !(await ensureNotRestrictedOrMaintenance(ack))) return;
        const result = await friendInviteManager.respondToInvite(anonId, inviteId, accept);
        ack?.(result);
      } catch (err) {
        console.error(`[SOCKET] friend:invite_respond error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not respond to chat invite.' });
      }
    });

    socket.on('friend:invite_cancel', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      const inviteId = typeof payload === 'object' ? String(payload?.inviteId || '') : '';
      const result = friendInviteManager.cancelInvite(anonId, inviteId);
      ack?.(result);
    });

    // =========================================================================
    // Optional Push-to-Talk Voice (WebRTC Signaling + Server Floor Referee)
    // =========================================================================

    socket.on('voice:request', async (_payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('voice:request', ack)) return;
      try {
        if (!(await ensureNotRestrictedOrMaintenance(ack))) return;
        const config = await getCachedSiteConfig();
        if (config && config.voiceEnabled === false) {
          ack?.({ ok: false, error: 'Voice chat is currently disabled by the admin.' });
          return;
        }
        const result = chatManager.requestVoice(anonId);
        ack?.(result);
      } catch (err) {
        console.error(`[SOCKET] voice:request error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not send voice request.' });
      }
    });

    socket.on('voice:respond', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('voice:respond', ack)) return;
      try {
        const accept = Boolean(payload && payload.accept);
        if (accept) {
          if (!(await ensureNotRestrictedOrMaintenance(ack))) return;
          const config = await getCachedSiteConfig();
          if (config && config.voiceEnabled === false) {
            chatManager.stopVoiceForUser(anonId, 'admin_disabled');
            ack?.({ ok: false, error: 'Voice chat is currently disabled by the admin.' });
            return;
          }
        }
        const iceServers = accept ? await getIceServers() : [];
        const result = chatManager.respondVoiceRequest(anonId, accept, iceServers);
        ack?.(result);
      } catch (err) {
        console.error(`[SOCKET] voice:respond error: ${err?.message}`);
        ack?.({ ok: false, error: 'Could not respond to voice request.' });
      }
    });

    socket.on('voice:floor_request', async (_payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('voice:floor_request', ack)) return;
      const result = chatManager.requestVoiceFloor(anonId);
      ack?.(result);
    });

    socket.on('voice:floor_release', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('voice:floor_release', ack)) return;
      const reason =
        typeof payload?.reason === 'string' && payload.reason.length <= 32
          ? payload.reason
          : 'released';
      const result = chatManager.releaseVoiceFloor(anonId, reason);
      ack?.(result);
    });

    socket.on('voice:signal', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('voice:signal', ack)) return;
      const result = chatManager.relayVoiceSignal(anonId, payload);
      ack?.(result);
    });

    socket.on('voice:stop', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      if (!checkEventRate('voice:stop', ack)) return;
      const reason =
        typeof payload?.reason === 'string' && payload.reason.length <= 32
          ? payload.reason
          : 'stopped';
      const result = chatManager.stopVoiceForUser(anonId, reason);
      ack?.(result);
    });

    socket.on('disconnect', () => {
      eventLimiter.clear();
      totalSocketCount = Math.max(0, totalSocketCount - 1);
      const ipKey = clientIp || 'unknown';
      const remaining = (socketsPerIp.get(ipKey) || 1) - 1;
      if (remaining <= 0) {
        socketsPerIp.delete(ipKey);
      } else {
        socketsPerIp.set(ipKey, remaining);
      }

      if (socket.data.verified && anonId) {
        const { fullyDisconnected } = chatManager.unregisterSocket(anonId, socket);
        if (fullyDisconnected) {
          friendInviteManager.cancelAllForUser(anonId, 'offline');
        }
        broadcastOnlineCount();
      }
    });
  });

  const kickBannedUser = (anonId) => {
    const sockets = chatManager.userSockets.get(anonId);
    if (!sockets) return;
    for (const sock of [...sockets]) {
      sock.data.verified = false;
      sock.data.banned = true;
      sock.emit('session:banned', { error: 'Your session has been banned.' });
      sock.disconnect(true);
    }
  };

  const clearAllTimers = () => {
    if (onlineBroadcastTimer) {
      clearTimeout(onlineBroadcastTimer);
      onlineBroadcastTimer = null;
    }
    clearInterval(cachePruneTimer);
    chatManager.clearAllTimers();
    friendInviteManager.clearAllTimers();
  };

  return {
    io,
    chatManager,
    friendInviteManager,
    kickBannedUser,
    clearAllTimers,
    getLiveMetrics: () => chatManager.getMetrics(),
  };
}
