import crypto from 'node:crypto';
import { sanitizeChatText } from '../utils/sanitize.js';
import { findSharedInterests, sanitizeInterests } from '../utils/interests.js';

export const RECONNECT_GRACE_MS = 30 * 1000;
export const INTEREST_FALLBACK_MS = 15 * 1000;
export const MAX_VOICE_TURN_MS = 60 * 1000;
export const MAX_RECENT_MESSAGES = 20;
export const MAX_SESSION_MESSAGE_LOOKUP = 150;
export const MIN_MESSAGES_FOR_FRIEND = 5;
export const MAX_VOICE_REQUESTS_PER_CHAT = 3;
export const MAX_FRIEND_REQUESTS_PER_CHAT = 3;
export const ALLOWED_REACTIONS = ['💚', '😂', '😮', '😢', '😡', '👍'];

const ALLOWED_REACTION_SET = new Set(ALLOWED_REACTIONS);
const SPAM_WINDOW_MS = 5000;
const SPAM_MAX_MESSAGES = 6;
const SPAM_MAX_REPEAT = 3;
const REPORT_SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const MAX_LAST_PARTNER_ENTRIES = 2000;
const MAX_SPAM_TRACKER_ENTRIES = 2000;
const MAX_ENDED_SNAPSHOT_ENTRIES = 1000;
const SPAM_TRACKER_IDLE_MS = 2 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 1000;

function formatReactionsForViewer(reactionsByUser, viewerId) {
  if (!reactionsByUser || reactionsByUser.size === 0) return [];
  const grouped = new Map();
  for (const [uid, emoji] of reactionsByUser.entries()) {
    const existing = grouped.get(emoji) || { emoji, count: 0, byMe: false };
    existing.count += 1;
    if (uid === viewerId) existing.byMe = true;
    grouped.set(emoji, existing);
  }
  return Array.from(grouped.values());
}

function formatReplyForViewer(replySnapshot, viewerId) {
  if (!replySnapshot) return null;
  return {
    id: replySnapshot.id,
    sender: replySnapshot.senderId === viewerId ? 'me' : 'partner',
    text: replySnapshot.text,
  };
}

export class ChatManager {
  constructor({
    areBlocked = async () => false,
    onChatStarted = async () => {},
    onPresenceChange = async () => {},
    moderateText = () => ({ blocked: false }),
    reconnectGraceMs = RECONNECT_GRACE_MS,
    interestFallbackMs = INTEREST_FALLBACK_MS,
    maxVoiceTurnMs = MAX_VOICE_TURN_MS,
  } = {}) {
    this.areBlocked = areBlocked;
    this.onChatStarted = onChatStarted;
    this.onPresenceChange = onPresenceChange;
    this.moderateText = moderateText;
    this.reconnectGraceMs = reconnectGraceMs;
    this.interestFallbackMs = interestFallbackMs;
    this.maxVoiceTurnMs = maxVoiceTurnMs;

    // anonId -> Set<socket>
    this.userSockets = new Map();
    // Array<{ anonId, joinedAt, interests: string[], fallbackToRandom: boolean, fallbackTimer: Timeout|null }>
    this.waitingQueue = [];
    // chatId -> ChatSession
    this.activeChats = new Map();
    // anonId -> chatId (strictly 1 active chat at a time per anonymous user)
    this.userActiveChat = new Map();
    // anonId -> last partner ID
    this.lastPartnerId = new Map();
    // anonId -> { partnerId, chatId, type, recentMessages, endedAt }
    this.recentEndedSnapshots = new Map();
    // anonId -> { timestamps: number[], lastText: string, repeatCount: number, lastActiveAt: number }
    this.spamTracker = new Map();
    this.matchingInProgress = false;

    this.cleanupTimer = setInterval(() => {
      this.pruneStaleState();
    }, CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref?.();
  }

  setBoundedMapEntry(map, key, value, maxEntries) {
    if (map.has(key)) {
      map.delete(key);
    } else if (map.size >= maxEntries) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, value);
  }

  getOnlineUserCount() {
    return this.userSockets.size;
  }

  getMetrics() {
    return {
      onlineUsers: this.userSockets.size,
      waitingUsers: this.waitingQueue.length,
      activeChats: this.activeChats.size,
    };
  }

  isUserOnline(anonId) {
    const set = this.userSockets.get(anonId);
    return Boolean(set && set.size > 0);
  }

  getActiveSession(anonId) {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) return null;
    return this.activeChats.get(chatId) || null;
  }

  emitToUser(anonId, event, payload) {
    const sockets = this.userSockets.get(anonId);
    if (!sockets) return;
    for (const sock of sockets) {
      sock.emit(event, payload);
    }
  }

  registerSocket(anonId, socket) {
    const wasOffline = !this.isUserOnline(anonId);
    let sockets = this.userSockets.get(anonId);
    if (!sockets) {
      sockets = new Set();
      this.userSockets.set(anonId, sockets);
    }
    sockets.add(socket);
    socket.join(`user:${anonId}`);

    if (wasOffline) {
      void this.onPresenceChange(anonId);
    }

    // Resume an active chat if this user reconnected within 30s grace period or opened another tab
    const chatId = this.userActiveChat.get(anonId);
    if (chatId) {
      const session = this.activeChats.get(chatId);
      if (session) {
        socket.join(session.roomName);
        const timer = session.disconnectedTimers.get(anonId);
        if (timer) {
          clearTimeout(timer);
          session.disconnectedTimers.delete(anonId);
          const partnerId = this.getPartnerId(session, anonId);
          this.emitToUser(partnerId, 'chat:partner_reconnected', { chatId });
        }

        const partnerId = this.getPartnerId(session, anonId);
        socket.emit('chat:resumed', {
          chatId: session.id,
          type: session.type,
          friendshipId: session.type === 'friend' ? session.id : session.friendshipId || null,
          partnerLabel: this.getPartnerLabelForUser(session, anonId),
          sharedInterests: session.sharedInterests || [],
          startedAt: session.startedAt,
          partnerReconnecting: session.disconnectedTimers.has(partnerId),
          myMessageCount: session.messageCounts[anonId] || 0,
          partnerMessageCount: session.messageCounts[partnerId] || 0,
          friendUnlocked: Boolean(session.friendUnlocked),
          friendStatus: this.getFriendStateForUser(session, anonId),
          partnerLastSeenMessageId: session.lastSeenMessageId?.[partnerId] || null,
          messages: session.recentMessages.map((m) => ({
            id: m.id,
            sender: m.senderId === anonId ? 'me' : 'partner',
            text: m.text,
            sentAt: m.sentAt,
            edited: Boolean(m.edited),
            editedAt: m.editedAt || null,
            replyTo: formatReplyForViewer(m.replyTo, anonId),
            reactions: formatReactionsForViewer(m.reactions, anonId),
          })),
        });
      }
    } else {
      // Inform reconnecting client immediately if no active chat remains on the server
      socket.emit('chat:no_active_session', {});
    }
  }

  unregisterSocket(anonId, socket) {
    const sockets = this.userSockets.get(anonId);
    if (!sockets) return { fullyDisconnected: false };
    sockets.delete(socket);

    if (sockets.size > 0) {
      return { fullyDisconnected: false };
    }

    this.userSockets.delete(anonId);
    this.removeFromQueue(anonId);
    void this.onPresenceChange(anonId);

    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) return { fullyDisconnected: true };

    const session = this.activeChats.get(chatId);
    if (!session) {
      this.userActiveChat.delete(anonId);
      return { fullyDisconnected: true };
    }

    // Start 30-second reconnect grace period (stop voice immediately so mic/audio never hangs)
    if (session.voice && session.voice.status !== 'off') {
      this.stopVoiceOnSession(session, 'partner_disconnected');
    }

    const partnerId = this.getPartnerId(session, anonId);
    this.emitToUser(partnerId, 'chat:partner_reconnecting', {
      chatId,
      graceSeconds: Math.round(this.reconnectGraceMs / 1000),
    });

    const existingTimer = session.disconnectedTimers.get(anonId);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      session.disconnectedTimers.delete(anonId);
      if (!this.isUserOnline(anonId) && this.activeChats.has(chatId)) {
        this.endChat(anonId, 'partner_timeout');
      }
    }, this.reconnectGraceMs);
    timer.unref?.();
    session.disconnectedTimers.set(anonId, timer);

    return { fullyDisconnected: true };
  }

  getPartnerId(session, anonId) {
    return session.participants[0] === anonId ? session.participants[1] : session.participants[0];
  }

  getPartnerLabelForUser(session, anonId) {
    if (!session) return null;
    if (session.partnerLabels && session.partnerLabels[anonId]) {
      return session.partnerLabels[anonId];
    }
    return session.partnerLabel || null;
  }

  updatePartnerLabelForUser(anonId, friendshipId, label) {
    const session = this.getActiveSession(anonId);
    if (!session) return;
    if (session.type === 'friend' && session.id !== String(friendshipId)) return;
    if (session.type === 'random' && session.friendshipId !== String(friendshipId)) return;
    if (!session.partnerLabels) session.partnerLabels = {};
    session.partnerLabels[anonId] = label;
  }

  getFriendStateForUser(session, anonId) {
    if (session.type === 'friend' || session.friendAccepted) return 'friends';
    if (!session.friendRequestBy) return 'none';
    return session.friendRequestBy === anonId ? 'sent' : 'received';
  }

  getPartnerOfActiveChat(anonId) {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) return null;
    const session = this.activeChats.get(chatId);
    if (!session) return null;
    return this.getPartnerId(session, anonId);
  }

  getReportableTarget(anonId) {
    const activeChatId = this.userActiveChat.get(anonId);
    if (activeChatId) {
      const session = this.activeChats.get(activeChatId);
      if (session) {
        return {
          chatId: session.id,
          partnerId: this.getPartnerId(session, anonId),
          chatType: session.type,
          messages: [...session.recentMessages],
          voiceWasActive: Boolean(session.voice?.wasActiveDuringChat),
          isActive: true,
        };
      }
    }

    this.pruneEndedSnapshots();
    const snap = this.recentEndedSnapshots.get(anonId);
    if (snap) {
      return {
        chatId: snap.chatId,
        partnerId: snap.partnerId,
        chatType: snap.type,
        messages: [...snap.recentMessages],
        voiceWasActive: Boolean(snap.voiceWasActive),
        isActive: false,
      };
    }

    return null;
  }

  clearQueueEntryTimer(entry) {
    if (entry?.fallbackTimer) {
      clearTimeout(entry.fallbackTimer);
      entry.fallbackTimer = null;
    }
  }

  removeFromQueue(anonId) {
    let removed = false;
    this.waitingQueue = this.waitingQueue.filter((item) => {
      if (item.anonId === anonId) {
        this.clearQueueEntryTimer(item);
        removed = true;
        return false;
      }
      return true;
    });
    return removed;
  }

  async joinRandomQueue(anonId, { interests = [] } = {}) {
    if (!this.isUserOnline(anonId)) {
      return { status: 'offline' };
    }

    if (this.userActiveChat.has(anonId)) {
      return { status: 'already_in_chat', chatId: this.userActiveChat.get(anonId) };
    }

    const cleanInterests = sanitizeInterests(interests);

    this.removeFromQueue(anonId);

    const entry = {
      anonId,
      joinedAt: Date.now(),
      interests: cleanInterests,
      fallbackToRandom: cleanInterests.length === 0,
      fallbackTimer: null,
    };

    if (cleanInterests.length > 0) {
      entry.fallbackTimer = setTimeout(() => {
        entry.fallbackTimer = null;
        if (!this.waitingQueue.includes(entry)) return;
        entry.fallbackToRandom = true;
        this.emitToUser(anonId, 'chat:interest_fallback', {
          interests: entry.interests,
          message: 'No shared-interest match found in 15s — matching with any available WUBian...',
        });
        void this.tryMatchQueue();
      }, this.interestFallbackMs);
      entry.fallbackTimer.unref?.();
    }

    this.waitingQueue.push(entry);

    this.emitToUser(anonId, 'chat:searching', {
      waitingCount: this.waitingQueue.length,
      interests: cleanInterests,
      fallbackSeconds: cleanInterests.length > 0 ? Math.round(this.interestFallbackMs / 1000) : 0,
    });

    await this.tryMatchQueue();
    return {
      status: this.userActiveChat.has(anonId) ? 'matched' : 'searching',
      interests: cleanInterests,
    };
  }

  leaveQueue(anonId) {
    const removed = this.removeFromQueue(anonId);
    if (removed) {
      this.emitToUser(anonId, 'chat:idle', { reason: 'search_cancelled' });
    }
    return removed;
  }

  async findBestMatchInQueue(requireSharedInterest) {
    for (let i = 0; i < this.waitingQueue.length; i += 1) {
      const candidateA = this.waitingQueue[i];
      if (requireSharedInterest && candidateA.interests.length === 0) continue;
      if (!requireSharedInterest && !candidateA.fallbackToRandom) continue;

      let chosenIndex = -1;
      let chosenShared = [];
      let fallbackSameAsLastIndex = -1;
      let fallbackSameAsLastShared = [];

      for (let j = i + 1; j < this.waitingQueue.length; j += 1) {
        const candidateB = this.waitingQueue[j];
        if (candidateA.anonId === candidateB.anonId) continue;

        const shared = findSharedInterests(candidateA.interests, candidateB.interests);
        if (requireSharedInterest) {
          if (shared.length === 0) continue;
        } else if (!candidateB.fallbackToRandom) {
          continue;
        }

        const blocked = await this.areBlocked(candidateA.anonId, candidateB.anonId);
        if (blocked) continue;

        const wasImmediateLast =
          this.lastPartnerId.get(candidateA.anonId) === candidateB.anonId ||
          this.lastPartnerId.get(candidateB.anonId) === candidateA.anonId;

        if (wasImmediateLast) {
          if (fallbackSameAsLastIndex === -1) {
            fallbackSameAsLastIndex = j;
            fallbackSameAsLastShared = shared;
          }
          continue;
        }

        chosenIndex = j;
        chosenShared = shared;
        break;
      }

      if (chosenIndex === -1 && fallbackSameAsLastIndex !== -1) {
        chosenIndex = fallbackSameAsLastIndex;
        chosenShared = fallbackSameAsLastShared;
      }

      if (chosenIndex !== -1) {
        const entryB = this.waitingQueue[chosenIndex];
        const entryA = this.waitingQueue[i];
        this.clearQueueEntryTimer(entryA);
        this.clearQueueEntryTimer(entryB);
        this.waitingQueue.splice(chosenIndex, 1);
        this.waitingQueue.splice(i, 1);

        await this.startSession(entryA.anonId, entryB.anonId, 'random', null, {
          sharedInterests: chosenShared,
        });
        return true;
      }
    }
    return false;
  }

  async tryMatchQueue() {
    if (this.matchingInProgress) return;
    this.matchingInProgress = true;

    try {
      let matchedAny = true;
      while (matchedAny && this.waitingQueue.length >= 2) {
        matchedAny = false;

        this.waitingQueue = this.waitingQueue.filter((entry) => {
          const valid = this.isUserOnline(entry.anonId) && !this.userActiveChat.has(entry.anonId);
          if (!valid) this.clearQueueEntryTimer(entry);
          return valid;
        });
        if (this.waitingQueue.length < 2) break;

        if (await this.findBestMatchInQueue(true)) {
          matchedAny = true;
          continue;
        }

        if (await this.findBestMatchInQueue(false)) {
          matchedAny = true;
        }
      }
    } finally {
      this.matchingInProgress = false;
    }
  }

  async startSession(userA, userB, type = 'random', customRoomId = null, options = {}) {
    if (userA === userB) return null;

    const chatId = customRoomId ? String(customRoomId) : crypto.randomBytes(12).toString('hex');
    const roomName = type === 'friend' ? `friend:${chatId}` : `chat:${chatId}`;

    const session = {
      id: chatId,
      type,
      roomName,
      participants: [userA, userB],
      messageCounts: {
        [userA]: 0,
        [userB]: 0,
      },
      // Last 20 messages kept for report evidence & reconnect resume
      recentMessages: [],
      // Capped lookup map of server-generated messages in this session for replies & reactions
      messageLookup: new Map(),
      sharedInterests: Array.isArray(options.sharedInterests) ? options.sharedInterests : [],
      partnerLabel: options.partnerLabel || null,
      partnerLabels: options.partnerLabels ? { ...options.partnerLabels } : null,
      friendshipId: type === 'friend' ? chatId : null,
      friendUnlocked: false,
      friendRequestBy: null,
      friendAccepted: type === 'friend',
      friendRequestCounts: {
        [userA]: 0,
        [userB]: 0,
      },
      voiceRequestCounts: {
        [userA]: 0,
        [userB]: 0,
      },
      lastSeenMessageId: {
        [userA]: null,
        [userB]: null,
      },
      // Optional push-to-talk voice state — always starts OFF (fresh consent required per chat)
      voice: {
        status: 'off', // 'off' | 'requested' | 'active'
        requestedBy: null,
        wasActiveDuringChat: false,
        initiatorId: null,
        floorHolder: null,
        floorGrantedAt: null,
        floorTimer: null,
      },
      startedAt: new Date().toISOString(),
      disconnectedTimers: new Map(),
    };

    this.activeChats.set(chatId, session);
    this.userActiveChat.set(userA, chatId);
    this.userActiveChat.set(userB, chatId);
    if (type === 'random') {
      this.setBoundedMapEntry(this.lastPartnerId, userA, userB, MAX_LAST_PARTNER_ENTRIES);
      this.setBoundedMapEntry(this.lastPartnerId, userB, userA, MAX_LAST_PARTNER_ENTRIES);
    }

    for (const uid of [userA, userB]) {
      const sockets = this.userSockets.get(uid);
      if (sockets) {
        for (const sock of sockets) {
          sock.join(roomName);
        }
      }
    }

    const basePayload = {
      chatId,
      type,
      friendshipId: type === 'friend' ? chatId : null,
      sharedInterests: session.sharedInterests,
      startedAt: session.startedAt,
      friendUnlocked: false,
      friendStatus: type === 'friend' ? 'friends' : 'none',
    };

    this.emitToUser(userA, 'chat:matched', {
      ...basePayload,
      partnerLabel: this.getPartnerLabelForUser(session, userA),
    });
    this.emitToUser(userB, 'chat:matched', {
      ...basePayload,
      partnerLabel: this.getPartnerLabelForUser(session, userB),
    });

    void this.onChatStarted(type);
    void this.onPresenceChange(userA);
    void this.onPresenceChange(userB);
    return session;
  }

  checkSpamRateLimit(anonId, text) {
    const now = Date.now();
    let tracker = this.spamTracker.get(anonId);
    if (!tracker) {
      tracker = { timestamps: [], lastText: '', repeatCount: 0, lastActiveAt: now };
      this.setBoundedMapEntry(this.spamTracker, anonId, tracker, MAX_SPAM_TRACKER_ENTRIES);
    }
    tracker.lastActiveAt = now;

    tracker.timestamps = tracker.timestamps.filter((ts) => now - ts < SPAM_WINDOW_MS);
    if (tracker.timestamps.length >= SPAM_MAX_MESSAGES) {
      return { ok: false, error: 'You are sending messages too fast. Please wait a few seconds.' };
    }

    const normalized = text.toLowerCase();
    if (normalized === tracker.lastText) {
      tracker.repeatCount += 1;
      if (tracker.repeatCount >= SPAM_MAX_REPEAT) {
        return { ok: false, error: 'Please avoid repeating the same message.' };
      }
    } else {
      tracker.lastText = normalized;
      tracker.repeatCount = 0;
    }

    tracker.timestamps.push(now);
    return { ok: true };
  }

  sendMessage(anonId, rawText, { replyToId = null } = {}) {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) {
      return { ok: false, error: 'You are not in an active chat.' };
    }

    const session = this.activeChats.get(chatId);
    if (!session) {
      this.userActiveChat.delete(anonId);
      return { ok: false, error: 'Chat session no longer exists.' };
    }

    // Strictly verify this user belongs to this active chat
    if (!session.participants.includes(anonId)) {
      return { ok: false, error: 'Unauthorized chat participant.' };
    }

    const sanitized = sanitizeChatText(rawText);
    if (!sanitized.ok) {
      return sanitized;
    }

    const spam = this.checkSpamRateLimit(anonId, sanitized.text);
    if (!spam.ok) {
      return { ok: false, error: spam.error, rateLimited: true };
    }

    const moderation = this.moderateText(sanitized.text);
    if (moderation?.blocked) {
      return {
        ok: false,
        moderated: true,
        match: moderation.match || null,
        error: 'Your message was blocked by the moderation filter.',
      };
    }

    // Resolve optional reply strictly from server-generated messages in THIS chat
    let replySnapshot = null;
    if (typeof replyToId === 'string' && replyToId.trim()) {
      const targetMsg = session.messageLookup.get(replyToId.trim());
      if (targetMsg) {
        replySnapshot = {
          id: targetMsg.id,
          senderId: targetMsg.senderId,
          text: targetMsg.text.slice(0, 140),
        };
      }
    }

    const message = {
      id: crypto.randomBytes(8).toString('hex'),
      senderId: anonId,
      text: sanitized.text,
      sentAt: new Date().toISOString(),
      edited: false,
      editedAt: null,
      replyTo: replySnapshot,
      reactions: new Map(), // anonId -> emoji
    };

    // Only real sanitized text messages increment messageCounts toward the 5-message friend unlock
    session.messageCounts[anonId] = (session.messageCounts[anonId] || 0) + 1;
    session.recentMessages.push(message);
    if (session.recentMessages.length > MAX_RECENT_MESSAGES) {
      session.recentMessages.shift();
    }

    session.messageLookup.set(message.id, message);
    if (session.messageLookup.size > MAX_SESSION_MESSAGE_LOOKUP) {
      const oldestKey = session.messageLookup.keys().next().value;
      if (oldestKey) session.messageLookup.delete(oldestKey);
    }

    const partnerId = this.getPartnerId(session, anonId);
    const myCount = session.messageCounts[anonId] || 0;
    const partnerCount = session.messageCounts[partnerId] || 0;

    let justUnlockedFriend = false;
    if (
      session.type === 'random' &&
      !session.friendUnlocked &&
      myCount >= MIN_MESSAGES_FOR_FRIEND &&
      partnerCount >= MIN_MESSAGES_FOR_FRIEND
    ) {
      session.friendUnlocked = true;
      justUnlockedFriend = true;
    }

    this.emitToUser(anonId, 'chat:message', {
      chatId,
      id: message.id,
      sender: 'me',
      text: message.text,
      sentAt: message.sentAt,
      replyTo: formatReplyForViewer(message.replyTo, anonId),
      reactions: [],
      myMessageCount: myCount,
      partnerMessageCount: partnerCount,
      friendUnlocked: Boolean(session.friendUnlocked),
    });

    this.emitToUser(partnerId, 'chat:message', {
      chatId,
      id: message.id,
      sender: 'partner',
      text: message.text,
      sentAt: message.sentAt,
      replyTo: formatReplyForViewer(message.replyTo, partnerId),
      reactions: [],
      myMessageCount: partnerCount,
      partnerMessageCount: myCount,
      friendUnlocked: Boolean(session.friendUnlocked),
    });

    if (justUnlockedFriend) {
      this.emitToUser(anonId, 'friend:unlocked', { chatId });
      this.emitToUser(partnerId, 'friend:unlocked', { chatId });
    }

    return { ok: true, message };
  }

  /**
   * Edits a message previously sent by anonId inside their active chat.
   * Strictly verifies chat participation & ownership, sanitizes and moderates new text,
   * and never increments messageCounts toward the 5-message friend unlock.
   */
  editMessage(anonId, messageId, rawText) {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) {
      return { ok: false, error: 'You are not in an active chat.' };
    }

    const session = this.activeChats.get(chatId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'Unauthorized chat participant.' };
    }

    if (typeof messageId !== 'string' || !messageId.trim()) {
      return { ok: false, error: 'Invalid message ID.' };
    }

    const targetMsg = session.messageLookup.get(messageId.trim());
    if (!targetMsg) {
      return { ok: false, error: 'Message not found in this chat.' };
    }

    if (targetMsg.senderId !== anonId) {
      return { ok: false, error: 'You can only edit your own messages.' };
    }

    const sanitized = sanitizeChatText(rawText);
    if (!sanitized.ok) {
      return sanitized;
    }

    const moderation = this.moderateText(sanitized.text);
    if (moderation?.blocked) {
      return {
        ok: false,
        moderated: true,
        match: moderation.match || null,
        error: 'Your edited message was blocked by the moderation filter.',
      };
    }

    targetMsg.text = sanitized.text;
    targetMsg.edited = true;
    targetMsg.editedAt = new Date().toISOString();

    const partnerId = this.getPartnerId(session, anonId);
    const payload = {
      chatId,
      messageId: targetMsg.id,
      text: targetMsg.text,
      edited: true,
      editedAt: targetMsg.editedAt,
    };

    this.emitToUser(anonId, 'chat:message_edited', payload);
    this.emitToUser(partnerId, 'chat:message_edited', payload);

    return {
      ok: true,
      messageId: targetMsg.id,
      text: targetMsg.text,
      edited: true,
      editedAt: targetMsg.editedAt,
    };
  }

  /**
   * Toggles a reaction on a server-generated message inside the user's active chat.
   * Strictly 1 reaction per user per message; tapping the same emoji removes it.
   * Reactions never count toward the 5-message friend unlock.
   */
  toggleReaction(anonId, messageId, emoji) {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) {
      return { ok: false, error: 'You are not in an active chat.' };
    }

    const session = this.activeChats.get(chatId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'Unauthorized chat participant.' };
    }

    if (typeof emoji !== 'string' || !ALLOWED_REACTION_SET.has(emoji)) {
      return { ok: false, error: 'Unsupported reaction emoji.' };
    }

    if (typeof messageId !== 'string' || !messageId.trim()) {
      return { ok: false, error: 'Invalid message ID.' };
    }

    const targetMsg = session.messageLookup.get(messageId.trim());
    if (!targetMsg) {
      return { ok: false, error: 'Message not found in this chat.' };
    }

    const current = targetMsg.reactions.get(anonId);
    if (current === emoji) {
      targetMsg.reactions.delete(anonId);
    } else {
      targetMsg.reactions.set(anonId, emoji);
    }

    const partnerId = this.getPartnerId(session, anonId);

    this.emitToUser(anonId, 'chat:reaction_updated', {
      chatId,
      messageId: targetMsg.id,
      reactions: formatReactionsForViewer(targetMsg.reactions, anonId),
    });

    this.emitToUser(partnerId, 'chat:reaction_updated', {
      chatId,
      messageId: targetMsg.id,
      reactions: formatReactionsForViewer(targetMsg.reactions, partnerId),
    });

    return {
      ok: true,
      messageId: targetMsg.id,
      reactions: formatReactionsForViewer(targetMsg.reactions, anonId),
    };
  }

  setTyping(anonId, isTyping) {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) return;
    const session = this.activeChats.get(chatId);
    if (!session || !session.participants.includes(anonId)) return;

    const partnerId = this.getPartnerId(session, anonId);
    this.emitToUser(partnerId, 'chat:typing', {
      chatId,
      isTyping: Boolean(isTyping),
    });
  }

  /**
   * Marks the partner's message as seen by anonId and notifies the partner in real time.
   */
  markSeen(anonId, messageId) {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) return { ok: false, error: 'You are not in an active chat.' };

    const session = this.activeChats.get(chatId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'Unauthorized chat participant.' };
    }

    if (typeof messageId !== 'string' || !messageId.trim()) {
      return { ok: false, error: 'Invalid message ID.' };
    }

    const targetMsg = session.messageLookup.get(messageId.trim());
    if (!targetMsg) {
      return { ok: false, error: 'Message not found in this chat.' };
    }

    // Users can only mark their partner's messages as seen
    if (targetMsg.senderId === anonId) {
      return { ok: false, error: 'Cannot mark your own message as seen.' };
    }

    if (session.lastSeenMessageId[anonId] === targetMsg.id) {
      return { ok: true, lastSeenMessageId: targetMsg.id, unchanged: true };
    }

    session.lastSeenMessageId[anonId] = targetMsg.id;
    const partnerId = this.getPartnerId(session, anonId);
    this.emitToUser(partnerId, 'chat:seen', {
      chatId,
      lastSeenMessageId: targetMsg.id,
      seenAt: new Date().toISOString(),
    });

    return { ok: true, lastSeenMessageId: targetMsg.id };
  }

  // =========================================================================
  // Optional Push-to-Talk (Walkie-Talkie) Voice — Server is the Referee
  // =========================================================================

  clearVoiceFloorTimer(session) {
    if (session?.voice?.floorTimer) {
      clearTimeout(session.voice.floorTimer);
      session.voice.floorTimer = null;
    }
  }

  requestVoice(anonId) {
    const session = this.getActiveSession(anonId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'You are not in an active chat.' };
    }
    if (session.voice.status === 'active') {
      return { ok: false, error: 'Voice is already active in this chat.' };
    }
    if (session.voice.status === 'requested') {
      if (session.voice.requestedBy === anonId) {
        return { ok: false, error: 'Voice request already sent. Waiting for partner.' };
      }
      return { ok: false, error: 'Your partner already requested voice. Accept or decline it.' };
    }

    const usedRequests = session.voiceRequestCounts?.[anonId] || 0;
    if (usedRequests >= MAX_VOICE_REQUESTS_PER_CHAT) {
      return {
        ok: false,
        limitReached: true,
        error: `You can send at most ${MAX_VOICE_REQUESTS_PER_CHAT} voice requests in a chat.`,
      };
    }

    if (!session.voiceRequestCounts) session.voiceRequestCounts = {};
    session.voiceRequestCounts[anonId] = usedRequests + 1;
    session.voice.status = 'requested';
    session.voice.requestedBy = anonId;

    const partnerId = this.getPartnerId(session, anonId);
    this.emitToUser(anonId, 'voice:request_sent', { chatId: session.id });
    this.emitToUser(partnerId, 'voice:requested', { chatId: session.id });
    return { ok: true, status: 'requested' };
  }

  respondVoiceRequest(anonId, accept, iceServers = []) {
    const session = this.getActiveSession(anonId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'You are not in an active chat.' };
    }
    if (session.voice.status !== 'requested') {
      return { ok: false, error: 'No pending voice request found.' };
    }
    if (session.voice.requestedBy === anonId) {
      return { ok: false, error: 'Waiting for your partner to respond to your voice request.' };
    }

    const requesterId = session.voice.requestedBy;

    if (!accept) {
      session.voice.status = 'off';
      session.voice.requestedBy = null;
      this.emitToUser(requesterId, 'voice:declined', { chatId: session.id });
      this.emitToUser(anonId, 'voice:declined', { chatId: session.id });
      return { ok: true, accepted: false };
    }

    session.voice.status = 'active';
    session.voice.wasActiveDuringChat = true;
    session.voice.initiatorId = requesterId;
    session.voice.floorHolder = null;
    session.voice.floorGrantedAt = null;
    this.clearVoiceFloorTimer(session);

    const maxTurnSeconds = Math.round(this.maxVoiceTurnMs / 1000);
    // Requester initiates WebRTC offer; responder creates answer
    this.emitToUser(requesterId, 'voice:started', {
      chatId: session.id,
      role: 'offerer',
      iceServers,
      maxTurnSeconds,
    });
    this.emitToUser(anonId, 'voice:started', {
      chatId: session.id,
      role: 'answerer',
      iceServers,
      maxTurnSeconds,
    });

    return { ok: true, accepted: true, status: 'active' };
  }

  requestVoiceFloor(anonId) {
    const session = this.getActiveSession(anonId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'You are not in an active chat.' };
    }
    if (session.voice.status !== 'active') {
      return { ok: false, error: 'Voice is not active in this chat.' };
    }

    const partnerId = this.getPartnerId(session, anonId);

    // Strictly ONE speaker at a time: if partner holds the floor, reject immediately as busy
    if (session.voice.floorHolder && session.voice.floorHolder !== anonId) {
      return { ok: false, busy: true, error: 'Partner is currently talking.' };
    }

    if (session.voice.floorHolder === anonId) {
      const expiresAt = (session.voice.floorGrantedAt || Date.now()) + this.maxVoiceTurnMs;
      return {
        ok: true,
        granted: true,
        expiresAt: new Date(expiresAt).toISOString(),
        maxTurnSeconds: Math.round(this.maxVoiceTurnMs / 1000),
      };
    }

    const now = Date.now();
    const expiresAtMs = now + this.maxVoiceTurnMs;
    session.voice.floorHolder = anonId;
    session.voice.floorGrantedAt = now;
    this.clearVoiceFloorTimer(session);

    session.voice.floorTimer = setTimeout(() => {
      if (session.voice.floorHolder === anonId) {
        this.releaseVoiceFloorInternal(session, 'time_limit');
      }
    }, this.maxVoiceTurnMs);
    session.voice.floorTimer.unref?.();

    const expiresAtIso = new Date(expiresAtMs).toISOString();
    const maxTurnSeconds = Math.round(this.maxVoiceTurnMs / 1000);

    this.emitToUser(anonId, 'voice:floor_changed', {
      chatId: session.id,
      holder: 'me',
      expiresAt: expiresAtIso,
      maxTurnSeconds,
    });
    this.emitToUser(partnerId, 'voice:floor_changed', {
      chatId: session.id,
      holder: 'partner',
      expiresAt: expiresAtIso,
      maxTurnSeconds,
    });

    return { ok: true, granted: true, expiresAt: expiresAtIso, maxTurnSeconds };
  }

  releaseVoiceFloor(anonId, reason = 'released') {
    const session = this.getActiveSession(anonId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'You are not in an active chat.' };
    }
    if (session.voice.floorHolder !== anonId) {
      return { ok: true, released: false };
    }
    this.releaseVoiceFloorInternal(session, reason);
    return { ok: true, released: true };
  }

  releaseVoiceFloorInternal(session, reason = 'released') {
    if (!session?.voice) return;
    this.clearVoiceFloorTimer(session);
    session.voice.floorHolder = null;
    session.voice.floorGrantedAt = null;

    const [userA, userB] = session.participants;
    const payload = { chatId: session.id, holder: 'none', reason };
    this.emitToUser(userA, 'voice:floor_changed', payload);
    this.emitToUser(userB, 'voice:floor_changed', payload);
  }

  relayVoiceSignal(anonId, payload) {
    const session = this.getActiveSession(anonId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, error: 'You are not in an active chat.' };
    }
    if (session.voice.status !== 'active') {
      return { ok: false, error: 'Voice is not active.' };
    }
    const type = typeof payload === 'object' && payload !== null ? payload.type : '';
    if (!['offer', 'answer', 'ice'].includes(type)) {
      return { ok: false, error: 'Invalid voice signal type.' };
    }
    if (!payload.data || typeof payload.data !== 'object') {
      return { ok: false, error: 'Invalid voice signal payload.' };
    }

    const partnerId = this.getPartnerId(session, anonId);
    this.emitToUser(partnerId, 'voice:signal', {
      chatId: session.id,
      type,
      data: payload.data,
    });
    return { ok: true };
  }

  stopVoiceOnSession(session, reason = 'stopped') {
    if (!session?.voice || session.voice.status === 'off') return false;
    this.clearVoiceFloorTimer(session);
    session.voice.status = 'off';
    session.voice.requestedBy = null;
    session.voice.initiatorId = null;
    session.voice.floorHolder = null;
    session.voice.floorGrantedAt = null;

    const [userA, userB] = session.participants;
    const payload = { chatId: session.id, reason };
    this.emitToUser(userA, 'voice:stopped', payload);
    this.emitToUser(userB, 'voice:stopped', payload);
    return true;
  }

  stopVoiceForUser(anonId, reason = 'stopped') {
    const session = this.getActiveSession(anonId);
    if (!session || !session.participants.includes(anonId)) {
      return { ok: false, stopped: false };
    }
    const stopped = this.stopVoiceOnSession(session, reason);
    return { ok: true, stopped };
  }

  disableVoiceAcrossAllChats() {
    let stoppedCount = 0;
    for (const session of this.activeChats.values()) {
      if (this.stopVoiceOnSession(session, 'admin_disabled')) {
        stoppedCount += 1;
      }
    }
    return stoppedCount;
  }

  endChat(anonId, reason = 'ended') {
    const chatId = this.userActiveChat.get(anonId);
    if (!chatId) return null;

    const session = this.activeChats.get(chatId);
    if (!session) {
      this.userActiveChat.delete(anonId);
      return null;
    }

    // Always stop push-to-talk voice immediately when a chat ends for any reason (End, Next, Block, Timeout)
    if (session.voice && session.voice.status !== 'off') {
      this.stopVoiceOnSession(session, reason);
    }

    for (const timer of session.disconnectedTimers.values()) {
      clearTimeout(timer);
    }
    session.disconnectedTimers.clear();

    const [userA, userB] = session.participants;
    const partnerId = this.getPartnerId(session, anonId);

    const now = Date.now();
    this.pruneEndedSnapshots(now);
    const snapshotBase = {
      chatId: session.id,
      type: session.type,
      recentMessages: [...session.recentMessages],
      voiceWasActive: Boolean(session.voice?.wasActiveDuringChat),
      endedAt: now,
    };
    this.setBoundedMapEntry(
      this.recentEndedSnapshots,
      userA,
      { ...snapshotBase, partnerId: userB },
      MAX_ENDED_SNAPSHOT_ENTRIES
    );
    this.setBoundedMapEntry(
      this.recentEndedSnapshots,
      userB,
      { ...snapshotBase, partnerId: userA },
      MAX_ENDED_SNAPSHOT_ENTRIES
    );

    this.activeChats.delete(chatId);
    this.userActiveChat.delete(userA);
    this.userActiveChat.delete(userB);

    for (const uid of [userA, userB]) {
      const sockets = this.userSockets.get(uid);
      if (sockets) {
        for (const sock of sockets) {
          sock.leave(session.roomName);
        }
      }
    }

    if (reason === 'partner_timeout') {
      this.emitToUser(partnerId, 'chat:ended', {
        chatId,
        type: session.type,
        reason: 'partner_timeout',
        message: 'Your partner did not reconnect within 30 seconds.',
      });
    } else if (reason === 'blocked') {
      this.emitToUser(anonId, 'chat:ended', {
        chatId,
        type: session.type,
        reason: 'blocked',
        message: 'Chat ended and user blocked.',
      });
      this.emitToUser(partnerId, 'chat:ended', {
        chatId,
        type: session.type,
        reason: 'partner_left',
        message: 'The chat has ended.',
      });
    } else {
      this.emitToUser(anonId, 'chat:ended', {
        chatId,
        type: session.type,
        reason: 'you_ended',
        message: 'You ended the chat.',
      });
      this.emitToUser(partnerId, 'chat:ended', {
        chatId,
        type: session.type,
        reason: 'partner_left',
        message: 'Your partner left the chat.',
      });
    }

    void this.onPresenceChange(userA);
    void this.onPresenceChange(userB);
    return session;
  }

  async nextChat(anonId, options = {}) {
    if (this.userActiveChat.has(anonId)) {
      this.endChat(anonId, 'next');
    }
    return this.joinRandomQueue(anonId, options);
  }

  pruneEndedSnapshots(now = Date.now()) {
    for (const [uid, snap] of this.recentEndedSnapshots.entries()) {
      if (now - snap.endedAt > REPORT_SNAPSHOT_TTL_MS) {
        this.recentEndedSnapshots.delete(uid);
      }
    }
  }

  pruneStaleState(now = Date.now()) {
    this.pruneEndedSnapshots(now);
    for (const [uid, tracker] of this.spamTracker.entries()) {
      const last = tracker.lastActiveAt || tracker.timestamps[tracker.timestamps.length - 1] || 0;
      if (now - last > SPAM_TRACKER_IDLE_MS && !this.userActiveChat.has(uid)) {
        this.spamTracker.delete(uid);
      }
    }
    while (this.lastPartnerId.size > MAX_LAST_PARTNER_ENTRIES) {
      const oldest = this.lastPartnerId.keys().next().value;
      if (oldest === undefined) break;
      this.lastPartnerId.delete(oldest);
    }
  }

  clearAllTimers() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    for (const entry of this.waitingQueue) {
      this.clearQueueEntryTimer(entry);
    }
    for (const session of this.activeChats.values()) {
      this.clearVoiceFloorTimer(session);
      for (const timer of session.disconnectedTimers.values()) {
        clearTimeout(timer);
      }
      session.disconnectedTimers.clear();
    }
  }
}
