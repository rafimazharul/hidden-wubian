/**
 * On-Device Chat History Storage (Browser IndexedDB ONLY).
 *
 * Privacy & architecture guarantees:
 * - Zero chat history is ever sent to or stored on the server/database.
 * - NEVER stores audio (only plain text messages, replies, and reactions).
 * - Stranger chats: saved while active (survives refresh/reconnect), read-only after ending,
 *   and automatically deleted 24 hours after ending.
 * - Friend chats: saved permanently on this device until deleted per-friend, cleared in settings,
 *   or automatically deleted when the friendship ends or the user is blocked.
 * - Paginated cursor queries load only the latest N messages first and fetch older ones on scroll.
 * - Gracefully degrades without throwing if IndexedDB is blocked (private mode) or storage is full.
 */

export const DB_NAME = 'hidden_wubian_chat_history';
export const DB_VERSION = 1;
export const CHATS_STORE = 'chats';
export const MESSAGES_STORE = 'messages';
export const STRANGER_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours after chat ends
export const DEFAULT_PAGE_SIZE = 30;

export function makeStrangerChatKey(chatId) {
  return `stranger:${String(chatId || '')}`;
}

export function makeFriendChatKey(friendshipId) {
  return `friend:${String(friendshipId || '')}`;
}

/**
 * Strictly sanitizes a message object before saving to IndexedDB so audio blobs/streams
 * or arbitrary objects can NEVER be stored on device.
 */
export function sanitizeMessageForStorage(chatKey, msg, seqValue) {
  const id = String(msg?.id || '');
  const sender = msg?.sender === 'me' ? 'me' : 'partner';
  const text = typeof msg?.text === 'string' ? msg.text : '';
  const sentAt = typeof msg?.sentAt === 'string' ? msg.sentAt : new Date().toISOString();

  let replyTo = null;
  if (msg?.replyTo && typeof msg.replyTo === 'object' && msg.replyTo.id) {
    replyTo = {
      id: String(msg.replyTo.id),
      sender: msg.replyTo.sender === 'me' ? 'me' : 'partner',
      text: typeof msg.replyTo.text === 'string' ? msg.replyTo.text.slice(0, 160) : '',
    };
  }

  const reactions = Array.isArray(msg?.reactions)
    ? msg.reactions
        .filter((r) => r && typeof r.emoji === 'string')
        .map((r) => ({
          emoji: String(r.emoji),
          count: Number.isFinite(Number(r.count)) ? Number(r.count) : 1,
          byMe: Boolean(r.byMe),
        }))
    : [];

  return {
    uid: `${chatKey}:${id}`,
    chatKey,
    id,
    sender,
    text,
    sentAt,
    edited: Boolean(msg?.edited),
    editedAt: typeof msg?.editedAt === 'string' ? msg.editedAt : null,
    seq: seqValue,
    replyTo,
    reactions,
  };
}

function isStorageFailureError(err) {
  const name = err?.name || '';
  return (
    name === 'QuotaExceededError' ||
    name === 'SecurityError' ||
    name === 'InvalidStateError' ||
    name === 'UnknownError' ||
    name === 'AbortError'
  );
}

let dbPromise = null;
let storageUnavailableReason = '';
let seqCounter = 0;

const warningListeners = new Set();
const historyChangeListeners = new Set();

function nextSeq(sentAtIso) {
  const parsed = Date.parse(sentAtIso);
  const baseMs = Number.isFinite(parsed) ? parsed : Date.now();
  seqCounter = (seqCounter + 1) % 1000;
  return baseMs * 1000 + seqCounter;
}

function notifyStorageWarning(reason) {
  if (storageUnavailableReason === reason) return;
  storageUnavailableReason = reason;
  for (const cb of warningListeners) {
    try {
      cb(reason);
    } catch {
      // Ignore listener errors
    }
  }
}

function notifyHistoryChanged() {
  for (const cb of historyChangeListeners) {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  }
}

export function getStorageWarning() {
  return storageUnavailableReason;
}

export function subscribeStorageWarning(cb) {
  warningListeners.add(cb);
  return () => warningListeners.delete(cb);
}

export function subscribeHistoryChanged(cb) {
  historyChangeListeners.add(cb);
  return () => historyChangeListeners.delete(cb);
}

function handleDbError(err) {
  if (isStorageFailureError(err)) {
    const isQuota = err?.name === 'QuotaExceededError';
    notifyStorageWarning(
      isQuota
        ? 'Device storage is full. Continuing without saving chat history.'
        : 'On-device chat storage is blocked (e.g., private browsing). Continuing without saving.'
    );
  }
}

function getIdbFactory() {
  if (typeof globalThis === 'undefined' || !globalThis.indexedDB) {
    return null;
  }
  return globalThis.indexedDB;
}

export function openChatHistoryDb() {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }

  const factory = getIdbFactory();
  if (!factory) {
    notifyStorageWarning(
      'On-device chat storage is not supported in this browser. Continuing without saving.'
    );
    return Promise.resolve(null);
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = factory.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(CHATS_STORE)) {
          const chatsStore = db.createObjectStore(CHATS_STORE, { keyPath: 'chatKey' });
          chatsStore.createIndex('by_updatedAt', 'updatedAt', { unique: false });
          chatsStore.createIndex('by_expiresAt', 'expiresAt', { unique: false });
          chatsStore.createIndex('by_type', 'type', { unique: false });
        }
        if (!db.objectStoreNames.contains(MESSAGES_STORE)) {
          const msgStore = db.createObjectStore(MESSAGES_STORE, { keyPath: 'uid' });
          msgStore.createIndex('by_chat_seq', ['chatKey', 'seq'], { unique: false });
          msgStore.createIndex('by_chatKey', 'chatKey', { unique: false });
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        dbPromise = null;
        handleDbError(req.error || { name: 'SecurityError' });
        resolve(null);
      };

      req.onblocked = () => {
        resolve(null);
      };
    } catch (err) {
      dbPromise = null;
      handleDbError(err);
      resolve(null);
    }
  });

  return dbPromise;
}

function txPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

/**
 * Deletes a single chat metadata entry and all of its stored messages.
 */
export async function deleteChatHistory(chatKey) {
  if (!chatKey) return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE, MESSAGES_STORE], 'readwrite');
    tx.objectStore(CHATS_STORE).delete(chatKey);

    const msgIndex = tx.objectStore(MESSAGES_STORE).index('by_chatKey');
    const range = IDBKeyRange.only(chatKey);
    await new Promise((resolve, reject) => {
      const cursorReq = msgIndex.openKeyCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve();
          return;
        }
        tx.objectStore(MESSAGES_STORE).delete(cursor.primaryKey);
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });

    await txPromise(tx);
    notifyHistoryChanged();
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

export async function deleteFriendHistory(friendshipId) {
  if (!friendshipId) return false;
  return deleteChatHistory(makeFriendChatKey(friendshipId));
}

/**
 * Auto-deletes ended stranger chats whose 24-hour retention window has expired.
 * Friend chats have expiresAt === null and are never auto-deleted.
 */
export async function pruneExpiredStrangerChats(now = Date.now()) {
  const db = await openChatHistoryDb();
  if (!db) return 0;

  try {
    const readTx = db.transaction([CHATS_STORE], 'readonly');
    const allChats = await reqPromise(readTx.objectStore(CHATS_STORE).getAll());
    const expiredKeys = (allChats || [])
      .filter((c) => c.type === 'random' && typeof c.expiresAt === 'number' && c.expiresAt <= now)
      .map((c) => c.chatKey);

    for (const key of expiredKeys) {
      await deleteChatHistory(key);
    }
    return expiredKeys.length;
  } catch (err) {
    handleDbError(err);
    return 0;
  }
}

/**
 * Removes any legacy non-friend (stranger) chats so only opted-in friend chats exist on device.
 */
export async function pruneStrangerChats() {
  const db = await openChatHistoryDb();
  if (!db) return 0;

  try {
    const readTx = db.transaction([CHATS_STORE], 'readonly');
    const allChats = await reqPromise(readTx.objectStore(CHATS_STORE).getAll());
    const strangerKeys = (allChats || [])
      .filter((c) => c.type !== 'friend')
      .map((c) => c.chatKey);

    for (const key of strangerKeys) {
      await deleteChatHistory(key);
    }
    return strangerKeys.length;
  } catch (err) {
    handleDbError(err);
    return 0;
  }
}

/**
 * Reads whether the user opted in to save chats on this device for a given friend.
 * Returns true (save enabled), false (user chose Don't Save), or null (not asked yet).
 */
export async function getFriendSavePreference(friendshipId) {
  if (!friendshipId) return null;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE], 'readonly');
    const record = await reqPromise(tx.objectStore(CHATS_STORE).get(makeFriendChatKey(friendshipId)));
    if (!record || typeof record.saveEnabled !== 'boolean') return null;
    return record.saveEnabled;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Saves the user's per-friend opt-in choice (saveEnabled: true | false) in IndexedDB.
 */
export async function setFriendSavePreference(friendshipId, saveEnabled, partnerLabel = 'Friend') {
  if (!friendshipId) return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  const chatKey = makeFriendChatKey(friendshipId);
  try {
    const tx = db.transaction([CHATS_STORE], 'readwrite');
    const store = tx.objectStore(CHATS_STORE);
    const existing = await reqPromise(store.get(chatKey));
    const now = Date.now();

    store.put({
      chatKey,
      type: 'friend',
      chatId: existing?.chatId || String(friendshipId),
      friendshipId: String(friendshipId),
      partnerLabel: partnerLabel || existing?.partnerLabel || 'Friend',
      sharedInterests: existing?.sharedInterests || [],
      status: existing?.status || 'active',
      saveEnabled: Boolean(saveEnabled),
      startedAt: existing?.startedAt || new Date(now).toISOString(),
      updatedAt: existing?.updatedAt || now,
      endedAt: existing?.endedAt || null,
      expiresAt: null,
      lastMessagePreview: existing?.lastMessagePreview || '',
      messageCount: existing?.messageCount || 0,
    });
    await txPromise(tx);
    notifyHistoryChanged();
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Creates or updates a chat record in IndexedDB.
 */
export async function upsertChatSession({
  chatKey,
  type,
  chatId = null,
  friendshipId = null,
  partnerLabel = null,
  sharedInterests = [],
  status = 'active',
  saveEnabled = undefined,
  startedAt = null,
}) {
  if (!chatKey) return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE], 'readwrite');
    const store = tx.objectStore(CHATS_STORE);
    const existing = await reqPromise(store.get(chatKey));
    const now = Date.now();

    const resolvedSaveEnabled =
      typeof saveEnabled === 'boolean'
        ? saveEnabled
        : typeof existing?.saveEnabled === 'boolean'
          ? existing.saveEnabled
          : false;

    const record = {
      chatKey,
      type: type === 'friend' ? 'friend' : 'random',
      chatId: chatId || existing?.chatId || null,
      friendshipId: friendshipId || existing?.friendshipId || null,
      partnerLabel:
        partnerLabel || existing?.partnerLabel || (type === 'friend' ? 'Friend' : 'Stranger'),
      sharedInterests:
        Array.isArray(sharedInterests) && sharedInterests.length > 0
          ? sharedInterests
          : existing?.sharedInterests || [],
      status,
      saveEnabled: resolvedSaveEnabled,
      startedAt: existing?.startedAt || startedAt || new Date(now).toISOString(),
      updatedAt: now,
      endedAt: status === 'active' ? null : existing?.endedAt || now,
      expiresAt: type === 'friend' ? null : status === 'active' ? null : existing?.expiresAt || null,
      lastMessagePreview: existing?.lastMessagePreview || '',
      messageCount: existing?.messageCount || 0,
    };

    store.put(record);
    await txPromise(tx);
    notifyHistoryChanged();
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Marks a chat as ended. Stranger chats get a 24-hour auto-delete timestamp;
 * friend chats remain stored permanently on this device.
 */
export async function markChatEnded(chatKey, endedAt = Date.now()) {
  if (!chatKey) return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE], 'readwrite');
    const store = tx.objectStore(CHATS_STORE);
    const existing = await reqPromise(store.get(chatKey));
    if (!existing) return false;

    const updated = {
      ...existing,
      status: 'ended',
      endedAt,
      updatedAt: Math.max(existing.updatedAt || 0, endedAt),
      expiresAt: existing.type === 'random' ? endedAt + STRANGER_TTL_MS : null,
    };
    store.put(updated);
    await txPromise(tx);
    notifyHistoryChanged();
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Saves one message (with replies & reactions; never audio) into IndexedDB.
 */
export async function saveMessage(chatKey, msg) {
  if (!chatKey || !msg?.id) return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE, MESSAGES_STORE], 'readwrite');
    const msgStore = tx.objectStore(MESSAGES_STORE);
    const chatStore = tx.objectStore(CHATS_STORE);

    const uid = `${chatKey}:${msg.id}`;
    const existingMsg = await reqPromise(msgStore.get(uid));
    const record = sanitizeMessageForStorage(
      chatKey,
      msg,
      existingMsg?.seq ?? nextSeq(msg.sentAt)
    );
    msgStore.put(record);

    const existingChat = await reqPromise(chatStore.get(chatKey));
    if (existingChat) {
      chatStore.put({
        ...existingChat,
        updatedAt: Date.now(),
        lastMessagePreview: record.text.slice(0, 80),
        messageCount: existingMsg
          ? existingChat.messageCount || 1
          : (existingChat.messageCount || 0) + 1,
      });
    }

    await txPromise(tx);
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Merges a batch of messages (e.g., from server chat:resumed) into IndexedDB without duplicating.
 */
export async function saveMessagesBatch(chatKey, msgs) {
  if (!chatKey || !Array.isArray(msgs) || msgs.length === 0) return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE, MESSAGES_STORE], 'readwrite');
    const msgStore = tx.objectStore(MESSAGES_STORE);
    const chatStore = tx.objectStore(CHATS_STORE);
    let added = 0;
    let lastPreview = '';

    for (const msg of msgs) {
      if (!msg?.id) continue;
      const uid = `${chatKey}:${msg.id}`;
      const existing = await reqPromise(msgStore.get(uid));
      const record = sanitizeMessageForStorage(
        chatKey,
        msg,
        existing?.seq ?? nextSeq(msg.sentAt)
      );
      msgStore.put(record);
      if (!existing) added += 1;
      lastPreview = record.text.slice(0, 80);
    }

    const existingChat = await reqPromise(chatStore.get(chatKey));
    if (existingChat) {
      chatStore.put({
        ...existingChat,
        updatedAt: Date.now(),
        lastMessagePreview: lastPreview || existingChat.lastMessagePreview || '',
        messageCount: (existingChat.messageCount || 0) + added,
      });
    }

    await txPromise(tx);
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Updates reactions on an already-stored message in IndexedDB.
 */
export async function updateMessageReactions(chatKey, messageId, reactions) {
  if (!chatKey || !messageId) return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([MESSAGES_STORE], 'readwrite');
    const store = tx.objectStore(MESSAGES_STORE);
    const uid = `${chatKey}:${messageId}`;
    const existing = await reqPromise(store.get(uid));
    if (!existing) return false;

    const cleanReactions = Array.isArray(reactions)
      ? reactions
          .filter((r) => r && typeof r.emoji === 'string')
          .map((r) => ({
            emoji: String(r.emoji),
            count: Number.isFinite(Number(r.count)) ? Number(r.count) : 1,
            byMe: Boolean(r.byMe),
          }))
      : [];

    store.put({
      ...existing,
      reactions: cleanReactions,
    });
    await txPromise(tx);
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Updates text & edited flag on an already-stored message in IndexedDB.
 */
export async function updateMessageText(chatKey, messageId, text, editedAt = null) {
  if (!chatKey || !messageId || typeof text !== 'string') return false;
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE, MESSAGES_STORE], 'readwrite');
    const msgStore = tx.objectStore(MESSAGES_STORE);
    const uid = `${chatKey}:${messageId}`;
    const existing = await reqPromise(msgStore.get(uid));
    if (!existing) return false;

    msgStore.put({
      ...existing,
      text,
      edited: true,
      editedAt: typeof editedAt === 'string' ? editedAt : new Date().toISOString(),
    });
    await txPromise(tx);
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Paginated message loader: loads only the latest `limit` messages first, or older messages
 * strictly before `beforeSeq` when scrolling up.
 */
export async function loadMessagesPage(
  chatKey,
  { limit = DEFAULT_PAGE_SIZE, beforeSeq = null } = {}
) {
  if (!chatKey) return { messages: [], hasMore: false, oldestSeq: null };
  const db = await openChatHistoryDb();
  if (!db) return { messages: [], hasMore: false, oldestSeq: null };

  try {
    const tx = db.transaction([MESSAGES_STORE], 'readonly');
    const index = tx.objectStore(MESSAGES_STORE).index('by_chat_seq');
    const upperBound =
      typeof beforeSeq === 'number' ? beforeSeq - 1 : Number.MAX_SAFE_INTEGER;
    const range = IDBKeyRange.bound([chatKey, 0], [chatKey, upperBound]);

    const collected = [];
    await new Promise((resolve, reject) => {
      const cursorReq = index.openCursor(range, 'prev');
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || collected.length >= limit + 1) {
          resolve();
          return;
        }
        collected.push(cursor.value);
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });

    const hasMore = collected.length > limit;
    const page = (hasMore ? collected.slice(0, limit) : collected).reverse();
    const oldestSeq = page.length > 0 ? page[0].seq : null;

    return {
      messages: page.map((m) => ({
        id: m.id,
        sender: m.sender,
        text: m.text,
        sentAt: m.sentAt,
        edited: Boolean(m.edited),
        editedAt: m.editedAt || null,
        seq: m.seq,
        replyTo: m.replyTo || null,
        reactions: Array.isArray(m.reactions) ? m.reactions : [],
      })),
      hasMore,
      oldestSeq,
    };
  } catch (err) {
    handleDbError(err);
    return { messages: [], hasMore: false, oldestSeq: null };
  }
}

/**
 * Lists saved chats sorted newest-first after pruning expired 24-hour stranger chats.
 */
export async function listSavedChats({ type = null } = {}) {
  await pruneExpiredStrangerChats();
  const db = await openChatHistoryDb();
  if (!db) return [];

  try {
    const tx = db.transaction([CHATS_STORE], 'readonly');
    const all = await reqPromise(tx.objectStore(CHATS_STORE).getAll());
    return (all || [])
      .filter((c) => (!type ? true : c.type === type))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch (err) {
    handleDbError(err);
    return [];
  }
}

/**
 * Synchronizes local friend chats with the authoritative server friend list:
 * - Updates custom friend labels locally
 * - Automatically deletes local chat history for any friendship that ended or was blocked!
 */
export async function syncLocalFriendsWithServer(serverFriends = []) {
  if (!Array.isArray(serverFriends)) return;
  const db = await openChatHistoryDb();
  if (!db) return;

  try {
    const activeMap = new Map(serverFriends.map((f) => [String(f.friendshipId), f]));
    const readTx = db.transaction([CHATS_STORE], 'readonly');
    const allChats = await reqPromise(readTx.objectStore(CHATS_STORE).getAll());
    const friendChats = (allChats || []).filter((c) => c.type === 'friend');

    for (const chat of friendChats) {
      const fid = String(chat.friendshipId || '');
      const liveFriend = activeMap.get(fid);
      if (!liveFriend) {
        // Friendship ended or user was blocked -> delete saved chat immediately!
        await deleteChatHistory(chat.chatKey);
      } else if (liveFriend.label && liveFriend.label !== chat.partnerLabel) {
        const writeTx = db.transaction([CHATS_STORE], 'readwrite');
        writeTx.objectStore(CHATS_STORE).put({
          ...chat,
          partnerLabel: liveFriend.label,
        });
        await txPromise(writeTx);
      }
    }
  } catch (err) {
    handleDbError(err);
  }
}

/**
 * Clears ALL locally stored chats and messages on this device.
 */
export async function clearAllChatHistory() {
  const db = await openChatHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([CHATS_STORE, MESSAGES_STORE], 'readwrite');
    tx.objectStore(CHATS_STORE).clear();
    tx.objectStore(MESSAGES_STORE).clear();
    await txPromise(tx);
    notifyHistoryChanged();
    return true;
  } catch (err) {
    handleDbError(err);
    return false;
  }
}

/**
 * Returns counts of locally saved stranger and friend chats for the Settings screen.
 */
export async function getLocalHistorySummary() {
  const chats = await listSavedChats();
  let strangerCount = 0;
  let friendCount = 0;
  for (const c of chats) {
    if (c.type === 'friend') friendCount += 1;
    else strangerCount += 1;
  }
  return { strangerCount, friendCount, total: chats.length };
}
