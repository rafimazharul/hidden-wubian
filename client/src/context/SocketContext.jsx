import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useSession } from './SessionContext.jsx';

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
  const [myMessageCount, setMyMessageCount] = useState(0);
  const [partnerMessageCount, setPartnerMessageCount] = useState(0);
  const [friendUnlocked, setFriendUnlocked] = useState(false);
  const [friendStatus, setFriendStatus] = useState('none');
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [partnerReconnecting, setPartnerReconnecting] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [canSafetyAct, setCanSafetyAct] = useState(false);
  const [searchInterests, setSearchInterests] = useState([]);
  const [interestFallbackActive, setInterestFallbackActive] = useState(false);

  const [friends, setFriends] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [incomingInvites, setIncomingInvites] = useState([]);
  const [outgoingInvites, setOutgoingInvites] = useState([]);
  const [inviteNotice, setInviteNotice] = useState('');

  const refreshFriends = useCallback(async () => {
    if (!session.gateVerified || session.banned || session.maintenanceMode) return;
    setFriendsLoading(true);
    try {
      const res = await fetch('/api/friends', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      setFriends(Array.isArray(data.friends) ? data.friends : []);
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
      setPartnerLastSeenMessageId(null);
      setStatusBanner('');
      setInterestFallbackActive(false);
    });

    socket.on('chat:matched', (payload) => {
      const isFriend = payload?.type === 'friend';
      const shared = Array.isArray(payload?.sharedInterests) ? payload.sharedInterests : [];
      setPhase('chatting');
      setChatMeta({
        chatId: payload?.chatId || null,
        type: isFriend ? 'friend' : 'random',
        friendshipId: payload?.friendshipId || null,
        partnerLabel: payload?.partnerLabel || null,
        canRename: false,
        sharedInterests: shared,
      });
      setMessages([]);
      setPartnerLastSeenMessageId(null);
      setMyMessageCount(0);
      setPartnerMessageCount(0);
      setFriendUnlocked(false);
      setFriendStatus(isFriend ? 'friends' : 'none');
      setPartnerTyping(false);
      setPartnerReconnecting(false);
      setInterestFallbackActive(false);
      setCanSafetyAct(true);
      setInviteNotice('');

      if (isFriend) {
        setStatusBanner(
          `Private friend chat started with ${payload?.partnerLabel || 'your friend'}. History is not stored.`
        );
      } else if (shared.length > 0) {
        setStatusBanner(`Matched on shared interest: ${shared.join(', ')}!`);
      } else {
        setStatusBanner('Connected with a fellow WUBian! Say hello.');
      }
    });

    socket.on('chat:resumed', (payload) => {
      const isFriend = payload?.type === 'friend';
      setPhase('chatting');
      setChatMeta({
        chatId: payload?.chatId || null,
        type: isFriend ? 'friend' : 'random',
        friendshipId: payload?.friendshipId || null,
        partnerLabel: payload?.partnerLabel || null,
        canRename: false,
        sharedInterests: Array.isArray(payload?.sharedInterests) ? payload.sharedInterests : [],
      });
      setMessages(Array.isArray(payload?.messages) ? payload.messages : []);
      setPartnerLastSeenMessageId(payload?.partnerLastSeenMessageId || null);
      setMyMessageCount(payload?.myMessageCount || 0);
      setPartnerMessageCount(payload?.partnerMessageCount || 0);
      setFriendUnlocked(Boolean(payload?.friendUnlocked));
      setFriendStatus(payload?.friendStatus || (isFriend ? 'friends' : 'none'));
      setPartnerReconnecting(Boolean(payload?.partnerReconnecting));
      setStatusBanner('Reconnected to your active chat.');
      setCanSafetyAct(true);
    });

    socket.on('chat:message', (msg) => {
      setMessages((prev) => {
        if (prev.some((item) => item.id === msg.id)) return prev;
        return [...prev, { ...msg, reactions: Array.isArray(msg.reactions) ? msg.reactions : [] }];
      });
      if (typeof msg.myMessageCount === 'number') setMyMessageCount(msg.myMessageCount);
      if (typeof msg.partnerMessageCount === 'number') setPartnerMessageCount(msg.partnerMessageCount);
      if (msg.friendUnlocked) setFriendUnlocked(true);
      if (msg.sender === 'partner') {
        setPartnerTyping(false);
      }
    });

    socket.on('chat:reaction_updated', ({ messageId, reactions }) => {
      if (!messageId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, reactions: Array.isArray(reactions) ? reactions : [] }
            : m
        )
      );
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

    socket.on('chat:ended', ({ message }) => {
      setPhase('ended');
      setPartnerTyping(false);
      setPartnerReconnecting(false);
      setStatusBanner(message || 'Chat ended.');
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
      setChatMeta((prev) => ({
        ...prev,
        friendshipId: friendshipId || prev.friendshipId,
        partnerLabel: label || prev.partnerLabel,
        canRename: typeof canRename === 'boolean' ? canRename : prev.canRename,
      }));
      setStatusBanner(`You are now friends with ${label || 'this WUBian'}! Check your Friends page.`);
      void refreshFriends();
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
    myMessageCount,
    partnerMessageCount,
    friendUnlocked,
    friendStatus,
    partnerTyping,
    partnerReconnecting,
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
