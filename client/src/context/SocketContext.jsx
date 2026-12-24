import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useSession } from './SessionContext.jsx';
import {
  DEFAULT_PAGE_SIZE,
  clearAllChatHistory,
  deleteChatHistory,
  getFriendSavePreference,
  getStorageWarning,
  loadMessagesPage,
  makeFriendChatKey,
  markChatEnded,
  pruneStrangerChats,
  saveMessage,
  saveMessagesBatch,
  setFriendSavePreference,
  subscribeStorageWarning,
  syncLocalFriendsWithServer,
  updateMessageReactions,
  updateMessageText,
  upsertChatSession,
} from '../storage/chatHistoryDb.js';

const SocketContext = createContext(null);

// In production on Vercel, VITE_SOCKET_URL points directly to the Render backend (e.g. https://hidden-wubian-api.onrender.com).
// In local dev, it is empty so Socket.IO connects to the same origin via Vite proxy.
const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || '').trim() || undefined;

async function fetchShortLivedSocketToken() {
  try {
    const res = await fetch('/api/gate/socket-token', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.token === 'string' ? data.token : null;
  } catch {
    return null;
  }
}

export function SocketProvider({ children }) {
  const { session } = useSession();

  const socketRef = useRef(null);
  const [socketInstance, setSocketInstance] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [hasConnectedOnce, setHasConnectedOnce] = useState(false);
  const [serverWaking, setServerWaking] = useState(false);
  const [onlineCount, setOnlineCount] = useState(0);

  // 'idle' | 'searching' | 'chatting' | 'ended'
  const [phase, setPhase] = useState('idle');
  const phaseRef = useRef('idle');
  phaseRef.current = phase;
  const [chatMeta, setChatMeta] = useState({
    chatId: null,
    type: 'random',
    friendshipId: null,
    partnerLabel: null,
    canRename: false,
    sharedInterests: [],
  });
  const [messages, setMessages] = useState([]);
  const [partnerLastSeenMessageId, setPartnerLastSeenMessageId] = useState(null);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [storageWarning, setStorageWarning] = useState(() => getStorageWarning());
  const [viewingHistoryChat, setViewingHistoryChat] = useState(null);
  const [savePromptFriend, setSavePromptFriend] = useState(null);
  const activeChatKeyRef = useRef(null);
  const saveChatOptInRef = useRef(false);
  const activeFriendshipIdRef = useRef(null);
  const messagesRef = useRef([]);
  const oldestSeqRef = useRef(null);
  const historySeqRef = useRef(0);
  messagesRef.current = messages;
  const [myMessageCount, setMyMessageCount] = useState(0);
  const [partnerMessageCount, setPartnerMessageCount] = useState(0);
  const [friendUnlocked, setFriendUnlocked] = useState(false);
  const [friendStatus, setFriendStatus] = useState('none');
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [partnerReconnecting, setPartnerReconnecting] = useState(false);
  const [partnerRestricted, setPartnerRestricted] = useState(null);
  const [statusBanner, setStatusBanner] = useState('');
  const [canSafetyAct, setCanSafetyAct] = useState(false);
  const [searchInterests, setSearchInterests] = useState([]);
  const [interestFallbackActive, setInterestFallbackActive] = useState(false);

  const [friends, setFriends] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [incomingInvites, setIncomingInvites] = useState([]);
  const [outgoingInvites, setOutgoingInvites] = useState([]);
  const [inviteNotice, setInviteNotice] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    // Ensure only opted-in friend chats exist on device (never save stranger chats)
    void pruneStrangerChats();
    const unsubWarn = subscribeStorageWarning((msg) => setStorageWarning(msg));
    return () => {
      unsubWarn();
    };
  }, []);

  const refreshFriends = useCallback(async () => {
    if (!session.gateVerified || session.banned || session.maintenanceMode) return;
    setFriendsLoading(true);
    try {
      const res = await fetch('/api/friends', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      const friendsList = Array.isArray(data.friends) ? data.friends : [];
      setFriends(friendsList);
      // Automatically delete local friend chats when a friendship has ended or user was blocked
      void syncLocalFriendsWithServer(friendsList);
      if (data.pendingInvites) {
        setIncomingInvites(data.pendingInvites.incoming || []);
        setOutgoingInvites(data.pendingInvites.outgoing || []);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setFriendsLoading(false);
    }
  }, [session.gateVerified, session.banned, session.maintenanceMode]);

  useEffect(() => {
    if (typeof window === 'undefined' || session.loading) return undefined;

    const socket = io(SOCKET_URL, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 8000,
      // Fetch a fresh short-lived HMAC token from first-party /api before every connect/reconnect
      auth: (cb) => {
        fetchShortLivedSocketToken().then((token) => cb(token ? { token } : {}));
      },
    });
    socketRef.current = socket;
    setSocketInstance(socket);

    socket.on('connect', () => {
      setSocketConnected(true);
      setHasConnectedOnce(true);
      setServerWaking(false);
      if (session.gateVerified && !session.banned && !session.maintenanceMode) {
        void refreshFriends();
      }
    });

    socket.on('connect_error', () => {
      setServerWaking(true);
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
      setPartnerTyping(false);
    });

    socket.on('online:count', ({ count }) => {
      if (typeof count === 'number') setOnlineCount(count);
    });

    socket.on('chat:searching', (payload) => {
      setPhase('searching');
      setPartnerTyping(false);
      setPartnerReconnecting(false);
      setPartnerRestricted(null);
      setPartnerLastSeenMessageId(null);
      setStatusBanner('');
      setCanSafetyAct(false);
      setSearchInterests(Array.isArray(payload?.interests) ? payload.interests : []);
      setInterestFallbackActive(false);
    });

    socket.on('chat:interest_fallback', ({ message }) => {
      setInterestFallbackActive(true);
      setStatusBanner(message || 'Expanding search to all available WUBians...');
    });

    socket.on('chat:idle', () => {
      setPhase('idle');
      setPartnerTyping(false);
      setPartnerReconnecting(false);
      setPartnerRestricted(null);
      setPartnerLastSeenMessageId(null);
      setStatusBanner('');
      setInterestFallbackActive(false);
    });

    // If the client was chatting and reconnected after the chat ended or server restarted,
    // immediately mark the chat ended instead of waiting for a failed send attempt.
    socket.on('chat:no_active_session', () => {
      if (phaseRef.current === 'chatting') {
        setPhase('ended');
        setPartnerTyping(false);
        setPartnerReconnecting(false);
        setSavePromptFriend(null);
        setStatusBanner('Stranger disconnected or left the chat.');
      }
    });

    socket.on('chat:matched', (payload) => {
      const isFriend = payload?.type === 'friend';
      const shared = Array.isArray(payload?.sharedInterests) ? payload.sharedInterests : [];
      const friendshipId = isFriend ? payload?.friendshipId || payload?.chatId || null : null;
      const friendLabel = payload?.partnerLabel || 'Friend';

      activeChatKeyRef.current = null;
      saveChatOptInRef.current = false;
      activeFriendshipIdRef.current = friendshipId;
      oldestSeqRef.current = null;
      const loadToken = ++historySeqRef.current;

      setViewingHistoryChat(null);
      setSavePromptFriend(null);
      setPhase('chatting');
      setChatMeta({
        chatId: payload?.chatId || null,
        type: isFriend ? 'friend' : 'random',
        friendshipId,
        partnerLabel: payload?.partnerLabel || null,
        canRename: false,
        sharedInterests: shared,
      });
      setMessages([]);
      setHasOlderMessages(false);
      setPartnerLastSeenMessageId(null);
      setMyMessageCount(0);
      setPartnerMessageCount(0);
      setFriendUnlocked(false);
      setFriendStatus(isFriend ? 'friends' : 'none');
      setPartnerTyping(false);
      setPartnerReconnecting(false);
      setPartnerRestricted(null);
      setInterestFallbackActive(false);
      setCanSafetyAct(true);
      setInviteNotice('');

      // ONLY friend chats can be saved on device, and ONLY after explicit user opt-in!
      if (isFriend && friendshipId) {
        const chatKey = makeFriendChatKey(friendshipId);
        void getFriendSavePreference(friendshipId).then(async (pref) => {
          if (historySeqRef.current !== loadToken) return;
          if (pref === true) {
            activeChatKeyRef.current = chatKey;
            saveChatOptInRef.current = true;
            await upsertChatSession({
              chatKey,
              type: 'friend',
              chatId: payload?.chatId || friendshipId,
              friendshipId,
              partnerLabel: friendLabel,
              status: 'active',
              saveEnabled: true,
              startedAt: payload?.startedAt || null,
            });
            const page = await loadMessagesPage(chatKey, { limit: DEFAULT_PAGE_SIZE });
            if (historySeqRef.current === loadToken && page.messages.length > 0) {
              oldestSeqRef.current = page.oldestSeq;
              setHasOlderMessages(page.hasMore);
              setMessages((prev) => {
                const merged = [...page.messages];
                for (const liveMsg of prev) {
                  if (!merged.some((m) => m.id === liveMsg.id)) merged.push(liveMsg);
                }
                return merged;
              });
            }
          } else if (pref === null) {
            // Ask user whether they want to save chats with this friend on this device
            setSavePromptFriend({ friendshipId, label: friendLabel });
          }
        });
      }

      if (isFriend) {
        setStatusBanner(`Private friend chat started with ${friendLabel}.`);
      } else if (shared.length > 0) {
        setStatusBanner(`Matched on shared interest: ${shared.join(', ')}!`);
      } else {
        setStatusBanner('Connected with a fellow WUBian! Say hello.');
      }
    });

    socket.on('chat:resumed', (payload) => {
      const isFriend = payload?.type === 'friend';
      const serverMessages = Array.isArray(payload?.messages) ? payload.messages : [];
      const friendshipId = payload?.friendshipId || (isFriend ? payload?.chatId : null) || null;
      const friendLabel = payload?.partnerLabel || 'Friend';

      activeChatKeyRef.current = null;
      saveChatOptInRef.current = false;
      activeFriendshipIdRef.current = friendshipId;
      oldestSeqRef.current = null;
      const loadToken = ++historySeqRef.current;

      setViewingHistoryChat(null);
      setPhase('chatting');
      setChatMeta({
        chatId: payload?.chatId || null,
        type: isFriend ? 'friend' : 'random',
        friendshipId,
        partnerLabel: payload?.partnerLabel || null,
        canRename: false,
        sharedInterests: Array.isArray(payload?.sharedInterests) ? payload.sharedInterests : [],
      });
      setMessages(serverMessages);
      setHasOlderMessages(false);
      setPartnerLastSeenMessageId(payload?.partnerLastSeenMessageId || null);
      setMyMessageCount(payload?.myMessageCount || 0);
      setPartnerMessageCount(payload?.partnerMessageCount || 0);
      setFriendUnlocked(Boolean(payload?.friendUnlocked));
      setFriendStatus(payload?.friendStatus || (isFriend ? 'friends' : 'none'));
      setPartnerReconnecting(Boolean(payload?.partnerReconnecting));
      setPartnerRestricted(null);
      setStatusBanner('Reconnected to your active chat.');
      setCanSafetyAct(true);

      // Restore from IndexedDB ONLY if this is an opted-in friend chat
      if (friendshipId && (isFriend || payload?.friendStatus === 'friends')) {
        const chatKey = makeFriendChatKey(friendshipId);
        void getFriendSavePreference(friendshipId).then(async (pref) => {
          if (historySeqRef.current !== loadToken || pref !== true) return;
          activeChatKeyRef.current = chatKey;
          saveChatOptInRef.current = true;
          await upsertChatSession({
            chatKey,
            type: 'friend',
            chatId: payload?.chatId || friendshipId,
            friendshipId,
            partnerLabel: friendLabel,
            status: 'active',
            saveEnabled: true,
            startedAt: payload?.startedAt || null,
          });
          await saveMessagesBatch(chatKey, serverMessages);
          const page = await loadMessagesPage(chatKey, { limit: DEFAULT_PAGE_SIZE });
          if (historySeqRef.current === loadToken && page.messages.length > 0) {
            oldestSeqRef.current = page.oldestSeq;
            setHasOlderMessages(page.hasMore);
            setMessages((prev) => {
              const merged = [...page.messages];
              for (const liveMsg of prev) {
                if (!merged.some((m) => m.id === liveMsg.id)) merged.push(liveMsg);
              }
              return merged;
            });
          }
        });
      }
    });

    socket.on('chat:message', (msg) => {
      const normalizedMsg = { ...msg, reactions: Array.isArray(msg.reactions) ? msg.reactions : [] };
      setMessages((prev) => {
        if (prev.some((item) => item.id === normalizedMsg.id)) return prev;
        return [...prev, normalizedMsg];
      });
      if (saveChatOptInRef.current && activeChatKeyRef.current) {
        void saveMessage(activeChatKeyRef.current, normalizedMsg);
      }
      if (typeof msg.myMessageCount === 'number') setMyMessageCount(msg.myMessageCount);
      if (typeof msg.partnerMessageCount === 'number') setPartnerMessageCount(msg.partnerMessageCount);
      if (msg.friendUnlocked) setFriendUnlocked(true);
      if (msg.sender === 'partner') {
        setPartnerTyping(false);
        setPartnerRestricted(null);
      }
    });

    socket.on('chat:reaction_updated', ({ messageId, reactions }) => {
      if (!messageId) return;
      const cleanReactions = Array.isArray(reactions) ? reactions : [];
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, reactions: cleanReactions }
            : m
        )
      );
      if (saveChatOptInRef.current && activeChatKeyRef.current) {
        void updateMessageReactions(activeChatKeyRef.current, messageId, cleanReactions);
      }
    });

    socket.on('chat:message_edited', ({ messageId, text, edited, editedAt }) => {
      if (!messageId || typeof text !== 'string') return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, text, edited: edited !== false, editedAt: editedAt || m.editedAt || null }
            : m
        )
      );
      if (saveChatOptInRef.current && activeChatKeyRef.current) {
        void updateMessageText(activeChatKeyRef.current, messageId, text, editedAt);
      }
    });

    socket.on('chat:typing', ({ isTyping }) => {
      setPartnerTyping(Boolean(isTyping));
    });

    socket.on('chat:seen', ({ lastSeenMessageId }) => {
      if (typeof lastSeenMessageId === 'string' && lastSeenMessageId) {
        setPartnerLastSeenMessageId(lastSeenMessageId);
      }
    });

    socket.on('chat:partner_reconnecting', ({ graceSeconds }) => {
      setPartnerReconnecting(true);
      setPartnerTyping(false);
      setStatusBanner(
        `Your partner disconnected — waiting up to ${graceSeconds || 30}s for them to reconnect...`
      );
    });

    socket.on('chat:partner_reconnected', () => {
      setPartnerReconnecting(false);
      setStatusBanner('Your partner reconnected!');
    });

    socket.on('chat:partner_restricted', ({ restrictedUntil, minutes }) => {
      setPartnerTyping(false);
      setPartnerRestricted({
        until: restrictedUntil || null,
        minutes: typeof minutes === 'number' && minutes > 0 ? minutes : 1,
      });
    });

    socket.on('chat:partner_unrestricted', () => {
      setPartnerRestricted(null);
    });

    socket.on('chat:ended', ({ message, reason }) => {
      setPhase('ended');
      setPartnerTyping(false);
      setPartnerReconnecting(false);
      setPartnerRestricted(null);
      setSavePromptFriend(null);
      setStatusBanner(message || 'Chat ended.');
      const endedKey = activeChatKeyRef.current;
      if (endedKey) {
        if (reason === 'blocked') {
          void deleteChatHistory(endedKey);
          setMessages([]);
          setHasOlderMessages(false);
          activeChatKeyRef.current = null;
          saveChatOptInRef.current = false;
          oldestSeqRef.current = null;
        } else if (saveChatOptInRef.current) {
          void markChatEnded(endedKey);
        }
      }
    });

    socket.on('friend:unlocked', () => {
      setFriendUnlocked(true);
      setStatusBanner('You both sent 5+ messages! Add Friend is now unlocked.');
    });

    socket.on('friend:request_sent', (payload) => {
      setFriendStatus('sent');
      if (payload?.friendshipId) {
        setChatMeta((prev) => ({
          ...prev,
          friendshipId: payload.friendshipId,
          partnerLabel: payload.label || prev.partnerLabel,
          canRename: Boolean(payload.canRename),
        }));
      }
    });

    socket.on('friend:request_received', (payload) => {
      setFriendStatus('received');
      if (payload?.friendshipId) {
        setChatMeta((prev) => ({
          ...prev,
          friendshipId: payload.friendshipId,
        }));
      }
    });

    socket.on('friend:request_declined', () => {
      setFriendStatus('none');
      setChatMeta((prev) => ({
        ...prev,
        friendshipId: null,
        canRename: false,
      }));
      setStatusBanner('Friend request was declined.');
    });

    socket.on('friend:accepted', ({ friendshipId, label, canRename }) => {
      setFriendStatus('friends');
      activeFriendshipIdRef.current = friendshipId || activeFriendshipIdRef.current;
      setChatMeta((prev) => ({
        ...prev,
        friendshipId: friendshipId || prev.friendshipId,
        partnerLabel: label || prev.partnerLabel,
        canRename: typeof canRename === 'boolean' ? canRename : prev.canRename,
      }));
      setStatusBanner(`You are now friends with ${label || 'this WUBian'}! Check your Friends page.`);
      void refreshFriends();

      // Ask whether the user wants to save chats with this new friend on this device
      if (friendshipId) {
        void getFriendSavePreference(friendshipId).then((pref) => {
          if (pref === null) {
            setSavePromptFriend({ friendshipId, label: label || 'this WUBian' });
          } else if (pref === true) {
            const chatKey = makeFriendChatKey(friendshipId);
            activeChatKeyRef.current = chatKey;
            saveChatOptInRef.current = true;
            void upsertChatSession({
              chatKey,
              type: 'friend',
              friendshipId,
              partnerLabel: label || 'Friend',
              status: 'active',
              saveEnabled: true,
            }).then(() => saveMessagesBatch(chatKey, messagesRef.current));
          }
        });
      }
    });

    socket.on('friend:presence', ({ friendshipId, online, inChat }) => {
      setFriends((prev) =>
        prev.map((f) =>
          f.friendshipId === friendshipId ? { ...f, online: Boolean(online), inChat: Boolean(inChat) } : f
        )
      );
    });

    socket.on('friend:list_updated', () => {
      void refreshFriends();
    });

    socket.on('friend:invite_received', (invite) => {
      setIncomingInvites((prev) => {
        if (prev.some((i) => i.inviteId === invite.inviteId)) return prev;
        return [...prev, invite];
      });
    });

    socket.on('friend:invite_sent', (invite) => {
      setOutgoingInvites((prev) => {
        if (prev.some((i) => i.inviteId === invite.inviteId)) return prev;
        return [...prev, invite];
      });
    });

    socket.on('friend:invite_cleared', ({ inviteId }) => {
      setIncomingInvites((prev) => prev.filter((i) => i.inviteId !== inviteId));
      setOutgoingInvites((prev) => prev.filter((i) => i.inviteId !== inviteId));
    });

    socket.on('friend:invite_declined', ({ inviteId, label }) => {
      setOutgoingInvites((prev) => prev.filter((i) => i.inviteId !== inviteId));
      setInviteNotice(`${label || 'Your friend'} declined the chat invite.`);
    });

    socket.on('friend:invite_timeout', ({ inviteId, label }) => {
      setIncomingInvites((prev) => prev.filter((i) => i.inviteId !== inviteId));
      setOutgoingInvites((prev) => prev.filter((i) => i.inviteId !== inviteId));
      setInviteNotice(`Chat invite with ${label || 'your friend'} expired after 30 seconds.`);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setSocketInstance(null);
    };
  }, [session.loading, session.gateVerified, session.banned, session.maintenanceMode, refreshFriends]);

  const emitWithAck = useCallback((event, payload = {}) => {
    return new Promise((resolve) => {
      if (!socketRef.current) {
        resolve({ ok: false, error: 'Not connected to server.' });
        return;
      }
      socketRef.current.emit(event, payload, (res) => resolve(res || { ok: true }));
    });
  }, []);

  const emitTyping = useCallback((isTyping) => {
    socketRef.current?.emit('chat:typing', { isTyping: Boolean(isTyping) });
  }, []);

  const emitSeen = useCallback((messageId) => {
    if (!messageId) return;
    socketRef.current?.emit('chat:seen', { messageId });
  }, []);

  const loadOlderMessages = useCallback(async () => {
    const key = viewingHistoryChat?.chatKey || activeChatKeyRef.current;
    if (!key || loadingOlderMessages || !hasOlderMessages) return 0;
    if (typeof oldestSeqRef.current !== 'number') return 0;

    setLoadingOlderMessages(true);
    try {
      const page = await loadMessagesPage(key, {
        limit: DEFAULT_PAGE_SIZE,
        beforeSeq: oldestSeqRef.current,
      });
      if (page.messages.length > 0) {
        oldestSeqRef.current = page.oldestSeq;
        setHasOlderMessages(page.hasMore);
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueOlder = page.messages.filter((m) => !existingIds.has(m.id));
          return [...uniqueOlder, ...prev];
        });
        return page.messages.length;
      }
      setHasOlderMessages(false);
      return 0;
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [viewingHistoryChat?.chatKey, loadingOlderMessages, hasOlderMessages]);

  const openReadOnlyHistory = useCallback(async (chatRecord) => {
    if (!chatRecord?.chatKey) return;
    const loadToken = ++historySeqRef.current;
    oldestSeqRef.current = null;
    setViewingHistoryChat(chatRecord);
    setMessages([]);
    setHasOlderMessages(false);
    setLoadingOlderMessages(true);

    try {
      const page = await loadMessagesPage(chatRecord.chatKey, { limit: DEFAULT_PAGE_SIZE });
      if (historySeqRef.current !== loadToken) return;
      oldestSeqRef.current = page.oldestSeq;
      setHasOlderMessages(page.hasMore);
      setMessages(page.messages);
    } finally {
      if (historySeqRef.current === loadToken) {
        setLoadingOlderMessages(false);
      }
    }
  }, []);

  const closeReadOnlyHistory = useCallback(() => {
    setViewingHistoryChat(null);
    if (phase !== 'chatting' && phase !== 'ended') {
      setMessages([]);
      setHasOlderMessages(false);
      oldestSeqRef.current = null;
    }
  }, [phase]);

  const deleteLocalChat = useCallback(async (chatKey) => {
    await deleteChatHistory(chatKey);
    if (viewingHistoryChat?.chatKey === chatKey) {
      setViewingHistoryChat(null);
      setMessages([]);
      setHasOlderMessages(false);
      oldestSeqRef.current = null;
    }
    if (activeChatKeyRef.current === chatKey) {
      setMessages([]);
      setHasOlderMessages(false);
      oldestSeqRef.current = null;
    }
  }, [viewingHistoryChat?.chatKey]);

  const setFriendSaveOptIn = useCallback(async (friendshipId, enabled, label = 'Friend') => {
    if (!friendshipId) return;
    await setFriendSavePreference(friendshipId, enabled, label);
    const chatKey = makeFriendChatKey(friendshipId);

    if (String(activeFriendshipIdRef.current || '') === String(friendshipId)) {
      if (enabled) {
        activeChatKeyRef.current = chatKey;
        saveChatOptInRef.current = true;
        await upsertChatSession({
          chatKey,
          type: 'friend',
          friendshipId,
          partnerLabel: label,
          status: 'active',
          saveEnabled: true,
        });
        if (messagesRef.current.length > 0) {
          await saveMessagesBatch(chatKey, messagesRef.current);
        }
      } else {
        saveChatOptInRef.current = false;
        if (activeChatKeyRef.current === chatKey) {
          activeChatKeyRef.current = null;
        }
      }
    }
  }, []);

  const respondSaveFriendChat = useCallback(
    async (shouldSave) => {
      const target = savePromptFriend;
      setSavePromptFriend(null);
      if (!target?.friendshipId) return;
      await setFriendSaveOptIn(target.friendshipId, Boolean(shouldSave), target.label || 'Friend');
    },
    [savePromptFriend, setFriendSaveOptIn]
  );

  const clearAllLocalChats = useCallback(async () => {
    await clearAllChatHistory();
    saveChatOptInRef.current = false;
    activeChatKeyRef.current = null;
    setViewingHistoryChat(null);
    if (phase !== 'chatting') {
      setMessages([]);
    }
    setHasOlderMessages(false);
    oldestSeqRef.current = null;
  }, [phase]);

  const value = {
    socket: socketInstance,
    socketConnected,
    hasConnectedOnce,
    serverWaking,
    onlineCount,
    phase,
    setPhase,
    chatMeta,
    setChatMeta,
    messages,
    setMessages,
    partnerLastSeenMessageId,
    hasOlderMessages,
    loadingOlderMessages,
    loadOlderMessages,
    storageWarning,
    viewingHistoryChat,
    openReadOnlyHistory,
    closeReadOnlyHistory,
    deleteLocalChat,
    clearAllLocalChats,
    savePromptFriend,
    respondSaveFriendChat,
    setFriendSaveOptIn,
    activeChatKey: activeChatKeyRef.current,
    myMessageCount,
    partnerMessageCount,
    friendUnlocked,
    friendStatus,
    partnerTyping,
    partnerReconnecting,
    partnerRestricted,
    statusBanner,
    setStatusBanner,
    canSafetyAct,
    setCanSafetyAct,
    searchInterests,
    interestFallbackActive,
    friends,
    friendsLoading,
    incomingInvites,
    outgoingInvites,
    inviteNotice,
    setInviteNotice,
    refreshFriends,
    emitWithAck,
    emitTyping,
    emitSeen,
  };

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used inside SocketProvider');
  return ctx;
}
