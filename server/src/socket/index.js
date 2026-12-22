import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { AnonUser, Block, DailyStats, Friendship, SiteConfig } from '../models/index.js';
import { readSignedAnonIdFromCookieHeader } from '../utils/cookies.js';
import { verifySocketToken } from '../utils/socketToken.js';
import { getDayKey } from '../utils/dateKey.js';
import {
  canUserRenameFriend,
  getFriendLabelForUser,
} from '../utils/friendLabel.js';
import { recordChatStarted } from '../services/statsService.js';
import {
  checkMessageModeration,
  getActiveRestriction,
  recordModerationViolation,
} from '../moderation/service.js';
import { ChatManager, MIN_MESSAGES_FOR_FRIEND } from './chatManager.js';
import { FriendInviteManager } from './friendManager.js';

async function checkBlockedPair(userA, userB) {
  const exists = await Block.exists({
    $or: [
      { blockerId: userA, blockedId: userB },
      { blockerId: userB, blockedId: userA },
    ],
  });
  return Boolean(exists);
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

export function createSocketServer(httpServer, { chatManager: customChatManager } = {}) {
  const allowedOriginSet = new Set(env.allowedOrigins);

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
    io.emit('online:count', { count: chatManager.getOnlineUserCount() });
  };

  // Authenticate socket via short-lived HMAC token (Vercel -> Render) OR signed HttpOnly cookie (same-origin)
  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token;
      const tokenAnonId = verifySocketToken(authToken);
      const cookieAnonId = readSignedAnonIdFromCookieHeader(socket.handshake.headers.cookie);
      const anonId = tokenAnonId || cookieAnonId;
      socket.data.anonId = anonId;
      socket.data.verified = false;
      socket.data.banned = false;

      if (!anonId) {
        return next();
      }

      const [user, config] = await Promise.all([
        AnonUser.findOne({ anonId })
          .select('gateVerified ageConfirmed banned banReason restrictedUntil')
          .lean(),
        SiteConfig.findById('global').select('maintenanceMode maintenanceMessage').lean(),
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
    const { anonId, verified } = socket.data;

    if (verified && anonId) {
      chatManager.registerSocket(anonId, socket);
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
        AnonUser.findOne({ anonId }).select('banned').lean(),
        SiteConfig.findById('global').select('maintenanceMode maintenanceMessage').lean(),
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

    socket.on('chat:message', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;

      const restriction = await getActiveRestriction(anonId);
      if (restriction.restricted) {
        const mins = Math.max(1, Math.ceil(restriction.remainingSeconds / 60));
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

    socket.on('chat:react', async (payload, ack) => {
      if (!(await ensureAllowed(ack))) return;
      const messageId = typeof payload === 'object' && payload !== null ? payload.messageId : '';
      const emoji = typeof payload === 'object' && payload !== null ? payload.emoji : '';
      const result = chatManager.toggleReaction(anonId, messageId, emoji);
      ack?.(result);
    });

    socket.on('chat:typing', async (payload) => {
      if (!socket.data.verified || !anonId) return;
      const isTyping = Boolean(payload && payload.isTyping);
      chatManager.setTyping(anonId, isTyping);
    });

    socket.on('chat:seen', (payload) => {
      if (!socket.data.verified || !anonId) return;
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

    socket.on('disconnect', () => {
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

  return {
    io,
    chatManager,
    friendInviteManager,
    kickBannedUser,
    getLiveMetrics: () => chatManager.getMetrics(),
  };
}
