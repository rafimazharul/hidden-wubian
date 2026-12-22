import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Send,
  SkipForward,
  Square,
  Search,
  Wifi,
  WifiOff,
  Loader2,
  AlertTriangle,
  MessageSquareText,
  Flag,
  ShieldBan,
  UserPlus,
  Check,
  X,
  Sparkles,
  Plus,
  Reply,
  ChevronDown,
  Pencil,
  Radio,
  History,
  ArrowLeft,
  Trash2,
  HardDrive,
} from 'lucide-react';
import { useSession } from '../context/SessionContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { ReportDialog } from '../components/ReportDialog.jsx';
import { BlockConfirmDialog } from '../components/BlockConfirmDialog.jsx';
import { OnlyTwoUsersDialog } from '../components/OnlyTwoUsersDialog.jsx';
import { ChatMessageRow } from '../components/ChatMessageRow.jsx';
import { VoiceWalkieTalkieBar } from '../components/VoiceWalkieTalkieBar.jsx';
import { renderRichEmojiText } from '../components/GlossyEmoji.jsx';
import { ServerWakeBanner } from '../components/ServerWakeBanner.jsx';
import { useVoiceWalkieTalkie } from '../hooks/useVoiceWalkieTalkie.js';
import {
  deleteFriendHistory,
  listSavedChats,
  makeStrangerChatKey,
  subscribeHistoryChanged,
} from '../storage/chatHistoryDb.js';

function formatHoursRemaining(expiresAt) {
  if (!expiresAt) return '';
  const diffMs = Math.max(0, expiresAt - Date.now());
  const hrs = Math.ceil(diffMs / (60 * 60 * 1000));
  if (hrs <= 1) return 'Expires in <1h';
  return `Auto-deletes in ~${hrs}h`;
}

const MAX_MESSAGE_LENGTH = 500;
const MAX_INTERESTS = 3;
const MIN_MESSAGES_FOR_FRIEND = 5;
const SUGGESTED_INTERESTS = ['CSE', 'BBA', 'Music', 'Cricket', 'Coding', 'Gaming', 'Movies', 'Books'];

export function ChatPage() {
  const { session, refreshSession } = useSession();
  const {
    socket,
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
    refreshFriends,
    emitWithAck,
    emitTyping,
    emitSeen,
  } = useSocket();
  const navigate = useNavigate();

  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [openPickerMsgId, setOpenPickerMsgId] = useState(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState(null);
  const [interests, setInterests] = useState([]);
  const [interestInput, setInterestInput] = useState('');
  const [inputError, setInputError] = useState('');
  const [moderationWarning, setModerationWarning] = useState('');
  const [blocking, setBlocking] = useState(false);
  const [friendBusy, setFriendBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);
  const [onlyTwoUsersOpen, setOnlyTwoUsersOpen] = useState(false);
  const [nextConfirming, setNextConfirming] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState('');
  // Mobile-only sticky chat controls bar: hidden by default during active chat, revealed smoothly when scrolling up (desktop always shows controls)
  const [controlsVisible, setControlsVisible] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [recentStrangerChats, setRecentStrangerChats] = useState([]);
  const [confirmDeleteHistory, setConfirmDeleteHistory] = useState(false);

  const typingTimerRef = useRef(null);
  const highlightTimerRef = useRef(null);
  const nextConfirmTimerRef = useRef(null);
  const isTypingSentRef = useRef(false);
  const lastMarkedSeenRef = useRef(null);
  const lastScrollTopRef = useRef(0);
  const skipAutoScrollRef = useRef(false);
  const messagesScrollRef = useRef(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const voice = useVoiceWalkieTalkie({
    socket,
    emitWithAck,
    phase,
    chatId: chatMeta.chatId,
    socketConnected,
    voiceEnabled: session.voiceEnabled !== false,
  });

  useEffect(() => {
    if (!session.loading && !session.gateVerified && !session.banned && !session.maintenanceMode) {
      navigate('/gate', { replace: true });
    }
  }, [session.loading, session.gateVerified, session.banned, session.maintenanceMode, navigate]);

  useEffect(() => {
    if (nextConfirmTimerRef.current) {
      clearTimeout(nextConfirmTimerRef.current);
      nextConfirmTimerRef.current = null;
    }
    setNextConfirming(false);
    setRenameOpen(false);
    setRenameDraft('');
    setRenameError('');
    lastMarkedSeenRef.current = null;
    if (phase === 'chatting') {
      setReplyingTo(null);
      setOpenPickerMsgId(null);
      setControlsVisible(false);
      lastScrollTopRef.current = 0;
    } else {
      setReplyingTo(null);
      setOpenPickerMsgId(null);
      setControlsVisible(true);
    }
  }, [phase, chatMeta.chatId]);

  // Emit real-time Seen receipt when partner's latest message is visible to this user
  useEffect(() => {
    if (phase !== 'chatting' || !socketConnected) return undefined;

    const markLatestPartnerMessageSeen = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const msg = messages[i];
        if (msg.sender === 'partner' && msg.id) {
          if (lastMarkedSeenRef.current !== msg.id) {
            lastMarkedSeenRef.current = msg.id;
            emitSeen(msg.id);
          }
          break;
        }
      }
    };

    markLatestPartnerMessageSeen();
    document.addEventListener('visibilitychange', markLatestPartnerMessageSeen);
    window.addEventListener('focus', markLatestPartnerMessageSeen);
    return () => {
      document.removeEventListener('visibilitychange', markLatestPartnerMessageSeen);
      window.removeEventListener('focus', markLatestPartnerMessageSeen);
    };
  }, [phase, socketConnected, messages, emitSeen]);

  // Load recent ended stranger chats (24h TTL) from on-device IndexedDB for read-only viewing
  useEffect(() => {
    let active = true;
    const loadRecent = async () => {
      const chats = await listSavedChats({ type: 'random' });
      if (!active) return;
      setRecentStrangerChats(chats.filter((c) => c.status === 'ended' && (c.messageCount || 0) > 0).slice(0, 8));
    };
    void loadRecent();
    const unsub = subscribeHistoryChanged(() => void loadRecent());
    return () => {
      active = false;
      unsub();
    };
  }, [phase]);

  useEffect(() => {
    setConfirmDeleteHistory(false);
  }, [viewingHistoryChat?.chatKey]);

  useEffect(() => {
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, partnerTyping]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (nextConfirmTimerRef.current) clearTimeout(nextConfirmTimerRef.current);
    };
  }, []);

  // Close open reaction picker when tapping outside both the toolbar and bubbles
  useEffect(() => {
    if (!openPickerMsgId) return undefined;
    const handlePointerDown = (e) => {
      if (!e.target.closest('[role="toolbar"]') && !e.target.closest('[data-msg-bubble="true"]')) {
        setOpenPickerMsgId(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [openPickerMsgId]);

  async function triggerLoadOlder() {
    const el = messagesScrollRef.current;
    const prevHeight = el ? el.scrollHeight : 0;
    skipAutoScrollRef.current = true;
    const loadedCount = await loadOlderMessages();
    if (loadedCount > 0 && el) {
      requestAnimationFrame(() => {
        const nextHeight = el.scrollHeight;
        el.scrollTop = Math.max(0, nextHeight - prevHeight);
      });
    }
  }

  function handleMessagesScroll(e) {
    const el = e.currentTarget;
    const currentTop = el.scrollTop;

    // Fetch older paginated messages from IndexedDB when scrolling near top
    if (currentTop < 80 && hasOlderMessages && !loadingOlderMessages) {
      void triggerLoadOlder();
    }

    if (phase !== 'chatting') return;
    // Auto-hide / scroll-up reveal is mobile-only; desktop keeps controls visible
    if (typeof window !== 'undefined' && window.innerWidth >= 768) return;
    const prevTop = lastScrollTopRef.current;
    const delta = currentTop - prevTop;

    // Reveal sticky controls when user scrolls UP slightly; hide again when scrolling back DOWN
    if (delta < -8) {
      setControlsVisible(true);
    } else if (delta > 12) {
      setControlsVisible(false);
    }
    lastScrollTopRef.current = currentTop;
  }

  function stopTypingSignal() {
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    if (isTypingSentRef.current) {
      emitTyping(false);
      isTypingSentRef.current = false;
    }
  }

  function addInterest(rawTag) {
    const clean = String(rawTag || '')
      .trim()
      .toLowerCase()
      .slice(0, 24);
    if (!clean) return;
    if (interests.length >= MAX_INTERESTS) return;
    if (interests.includes(clean)) return;
    setInterests((prev) => [...prev, clean]);
    setInterestInput('');
  }

  function removeInterest(tag) {
    setInterests((prev) => prev.filter((item) => item !== tag));
  }

  async function handleFindMatch() {
    setInputError('');
    setModerationWarning('');
    setStatusBanner('');
    const res = await emitWithAck('chat:find', { interests });
    if (res && !res.ok) {
      if (res.restricted) {
        setModerationWarning(res.error);
      } else {
        setInputError(res.error || 'Could not start matching.');
      }
      if (res.requiresGate) void refreshSession();
    }
  }

  async function handleCancelSearch() {
    await emitWithAck('chat:cancel', {});
    setPhase('idle');
  }

  async function handleEndChat() {
    stopTypingSignal();
    setReplyingTo(null);
    await voice.stopVoice('ended');
    await emitWithAck('chat:end', {});
  }

  async function handleNextChat() {
    stopTypingSignal();
    setInputError('');
    setModerationWarning('');
    const res = await emitWithAck('chat:next', { interests });
    if (res && !res.ok) {
      if (res.onlyTwoUsers) {
        setOnlyTwoUsersOpen(true);
        return;
      }
      if (res.restricted) {
        setModerationWarning(res.error);
      } else {
        setInputError(res.error || 'Could not find a new match.');
      }
      return;
    }
    setMessages([]);
    setReplyingTo(null);
    setOpenPickerMsgId(null);
    setStatusBanner('');
  }

  function handleNextButtonClick() {
    if (phase !== 'chatting' || !socketConnected) return;
    // If only 2 total users are online on the site, Next is not allowed — show popup instead
    if (onlineCount <= 2) {
      setNextConfirming(false);
      if (nextConfirmTimerRef.current) {
        clearTimeout(nextConfirmTimerRef.current);
        nextConfirmTimerRef.current = null;
      }
      setOnlyTwoUsersOpen(true);
      return;
    }

    if (!nextConfirming) {
      setNextConfirming(true);
      if (nextConfirmTimerRef.current) clearTimeout(nextConfirmTimerRef.current);
      nextConfirmTimerRef.current = setTimeout(() => {
        setNextConfirming(false);
        nextConfirmTimerRef.current = null;
      }, 4000);
      return;
    }

    if (nextConfirmTimerRef.current) {
      clearTimeout(nextConfirmTimerRef.current);
      nextConfirmTimerRef.current = null;
    }
    setNextConfirming(false);
    void handleNextChat();
  }

  async function handleSaveInChatFriendName(e) {
    e?.preventDefault();
    if (!chatMeta.friendshipId || !chatMeta.canRename || renameBusy) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenameError('Please enter a name.');
      return;
    }
    setRenameBusy(true);
    setRenameError('');
    try {
      const res = await fetch(`/api/friends/${chatMeta.friendshipId}/rename`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRenameError(data?.error || 'Could not save friend name.');
        return;
      }
      setChatMeta((prev) => ({
        ...prev,
        partnerLabel: data.label,
        canRename: false,
      }));
      setRenameOpen(false);
      setRenameDraft('');
      setStatusBanner(`Saved friend name as "${data.label}".`);
      void refreshFriends();
    } catch {
      setRenameError('Network error while saving name.');
    } finally {
      setRenameBusy(false);
    }
  }

  async function handleSendFriendRequest() {
    if (friendBusy) return;
    setFriendBusy(true);
    setInputError('');
    const res = await emitWithAck('friend:request', {});
    setFriendBusy(false);
    if (!res.ok) {
      setInputError(res.error || 'Could not send friend request.');
    }
  }

  async function handleRespondFriendRequest(accept) {
    if (friendBusy) return;
    setFriendBusy(true);
    setInputError('');
    const res = await emitWithAck('friend:request_respond', { accept });
    setFriendBusy(false);
    if (!res.ok) {
      setInputError(res.error || 'Could not respond to friend request.');
    }
  }

  async function handleOneTapBlock() {
    if (blocking || !canSafetyAct) return;
    stopTypingSignal();
    void voice.stopVoice('blocked');
    setBlocking(true);
    try {
      const res = await fetch('/api/safety/block', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) {
        setInputError(data?.error || 'Could not block user.');
        return;
      }
      // Immediately delete local history for this blocked user / friendship
      if (chatMeta.friendshipId) {
        void deleteFriendHistory(chatMeta.friendshipId);
      } else if (chatMeta.chatId) {
        void deleteLocalChat(makeStrangerChatKey(chatMeta.chatId));
      }
      setPhase('ended');
      setCanSafetyAct(false);
      setReplyingTo(null);
      setStatusBanner('Chat ended and user blocked.');
      setBlockDialogOpen(true);
    } catch {
      setInputError('Network error while blocking user.');
    } finally {
      setBlocking(false);
    }
  }

  function handleSelectReply(msg) {
    setReplyingTo({
      id: msg.id,
      sender: msg.sender,
      text: msg.text.slice(0, 140),
    });
    setOpenPickerMsgId(null);
    inputRef.current?.focus();
  }

  async function handleReact(messageId, emoji) {
    if (phase !== 'chatting') return;
    const res = await emitWithAck('chat:react', { messageId, emoji });
    if (res && !res.ok) {
      setInputError(res.error || 'Could not update reaction.');
    }
  }

  function handleScrollToMessage(targetId) {
    const el = document.getElementById(`msg-${targetId}`);
    if (!el) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedMsgId(null);
    }, 650);
  }

  function handleDraftChange(value) {
    setDraft(value);
    if (inputError) setInputError('');
    if (nextConfirming) {
      setNextConfirming(false);
      if (nextConfirmTimerRef.current) {
        clearTimeout(nextConfirmTimerRef.current);
        nextConfirmTimerRef.current = null;
      }
    }

    if (phase !== 'chatting') return;

    if (value.trim().length > 0) {
      if (!isTypingSentRef.current) {
        emitTyping(true);
        isTypingSentRef.current = true;
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        stopTypingSignal();
      }, 2000);
    } else {
      stopTypingSignal();
    }
  }

  async function handleSendMessage(e) {
    e?.preventDefault();
    if (phase !== 'chatting' || !socketConnected) return;

    // Keep mobile virtual keyboard open by preserving focus inside the user gesture
    inputRef.current?.focus({ preventScroll: true });

    const trimmed = draft.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setInputError(`Maximum message length is ${MAX_MESSAGE_LENGTH} characters.`);
      return;
    }

    stopTypingSignal();
    if (nextConfirming) {
      setNextConfirming(false);
      if (nextConfirmTimerRef.current) {
        clearTimeout(nextConfirmTimerRef.current);
        nextConfirmTimerRef.current = null;
      }
    }
    const pendingText = draft;
    const pendingReply = replyingTo;
    setDraft('');
    setReplyingTo(null);
    setControlsVisible(false);
    setInputError('');
    setModerationWarning('');

    const res = await emitWithAck('chat:message', {
      text: trimmed,
      replyToId: pendingReply?.id || null,
    });
    if (res && !res.ok) {
      if (res.moderated || res.restricted) {
        setModerationWarning(
          res.error || 'Message was blocked by our moderation filter and not delivered.'
        );
      } else {
        setInputError(res.error || 'Message could not be sent.');
        setDraft(pendingText);
        setReplyingTo(pendingReply);
      }
    }
  }

  function handleComposerKeyDown(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  }

  if (session.loading) {
    if (session.wakingUp) {
      return (
        <div className="my-auto">
          <ServerWakeBanner onRetry={refreshSession} />
        </div>
      );
    }
    return (
      <div className="hw-glass my-auto rounded-3xl p-8 text-center">
        <Loader2
          size={24}
          className="mx-auto animate-spin"
          style={{ color: 'var(--hw-accent)' }}
          aria-hidden="true"
        />
        <p className="mt-3 text-sm hw-text-muted">Preparing your anonymous chat...</p>
      </div>
    );
  }

  if (session.banned) {
    return (
      <div className="hw-glass mx-auto my-auto max-w-lg rounded-3xl p-6 sm:p-8 space-y-2">
        <h1 className="text-xl font-bold" style={{ color: 'var(--hw-danger)' }}>
          Session Banned
        </h1>
        <p className="text-sm hw-text-muted">
          You cannot access chat because this anonymous session has been banned.
        </p>
      </div>
    );
  }

  if (session.maintenanceMode) {
    return (
      <div className="hw-glass mx-auto my-auto max-w-lg rounded-3xl p-6 sm:p-8 space-y-2">
        <h1 className="text-xl font-bold">Maintenance Mode</h1>
        <p className="text-sm hw-text-muted">
          {session.maintenanceMessage || 'Hidden WUBian is temporarily down for maintenance.'}
        </p>
      </div>
    );
  }

  const isFriendChat = chatMeta.type === 'friend';
  const partnerName = isFriendChat ? chatMeta.partnerLabel || 'Friend' : 'Stranger';

  const statusText = socketConnected
    ? `${onlineCount} online`
    : serverWaking
      ? 'Waking up server...'
      : hasConnectedOnce
        ? 'Reconnecting...'
        : 'Connecting...';

  const renderControlsBar = (isStickyOverlay = false) => (
    <div
      className={`hw-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2 ${
        isStickyOverlay ? 'w-full' : 'shrink-0'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          {socketConnected ? (
            <Wifi size={15} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
          ) : (
            <WifiOff size={15} style={{ color: 'var(--hw-warm)' }} aria-hidden="true" />
          )}
          <span>{statusText}</span>
        </span>
        {phase === 'chatting' && (
          <span className="hw-surface-muted rounded-full px-2.5 py-0.5 text-xs font-medium">
            {isFriendChat ? `Friend · ${partnerName}` : 'Random 1-to-1'}
          </span>
        )}
        {phase === 'chatting' && chatMeta.sharedInterests?.length > 0 && (
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold hw-surface-muted"
            style={{ color: 'var(--hw-accent)' }}
          >
            <Sparkles size={11} aria-hidden="true" />
            {chatMeta.sharedInterests.join(', ')}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {(phase === 'chatting' || (phase === 'ended' && canSafetyAct)) && (
          <>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
              style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-warm)' }}
            >
              <Flag size={13} aria-hidden="true" />
              <span>Report</span>
            </button>
            <button
              type="button"
              onClick={handleOneTapBlock}
              disabled={blocking}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80 disabled:opacity-50"
              style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
            >
              <ShieldBan size={13} aria-hidden="true" />
              <span>{blocking ? 'Blocking...' : 'Block'}</span>
            </button>
          </>
        )}

        {phase === 'chatting' && session.voiceEnabled !== false && voice.voiceState === 'off' && (
          <button
            type="button"
            onClick={() => void voice.requestVoice()}
            disabled={!socketConnected}
            aria-label="Request push-to-talk voice"
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80 disabled:opacity-45"
            style={{ borderColor: 'var(--hw-accent)', color: 'var(--hw-accent)' }}
          >
            <Radio size={13} aria-hidden="true" />
            <span>Voice</span>
          </button>
        )}

        {phase === 'chatting' && (
          <button
            type="button"
            onClick={handleEndChat}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            <Square size={12} aria-hidden="true" />
            <span>End</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
      {/* Outside active chat, show the standard top status/actions bar */}
      {phase !== 'chatting' && renderControlsBar(false)}

      {/* On PC / Desktop (md+), always keep the chat controls bar visible during active chat */}
      {phase === 'chatting' && <div className="hidden md:block">{renderControlsBar(false)}</div>}

      {/* Optional Push-to-Talk Walkie-Talkie Voice Bar */}
      {phase === 'chatting' && <VoiceWalkieTalkieBar voice={voice} partnerName={partnerName} />}

      {/* Add Friend bar: compact when unlocked/requested, subtle when locked */}
      {phase === 'chatting' &&
        !isFriendChat &&
        (friendUnlocked || friendStatus !== 'none' || !composerFocused) && (
          <div className="hw-glass flex shrink-0 flex-col gap-2 rounded-2xl px-3.5 py-1.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {friendStatus === 'friends' ? (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: 'var(--hw-accent)' }}>
                    Friends{chatMeta.partnerLabel ? ` · ${chatMeta.partnerLabel}` : '!'} Reconnect
                    anytime from Friends.
                  </span>
                  <div className="flex items-center gap-2">
                    {chatMeta.friendshipId && chatMeta.canRename && !renameOpen && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenameOpen(true);
                          setRenameError('');
                        }}
                        className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                        style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                      >
                        <Pencil size={11} aria-hidden="true" />
                        Save Name (1x)
                      </button>
                    )}
                    <Link
                      to="/friends"
                      className="font-semibold underline"
                      style={{ color: 'var(--hw-accent)' }}
                    >
                      Open Friends
                    </Link>
                  </div>
                </div>
              ) : friendStatus === 'received' ? (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">Your partner sent a friend request!</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => handleRespondFriendRequest(true)}
                      className="hw-btn-primary inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-bold"
                    >
                      <Check size={13} aria-hidden="true" />
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => handleRespondFriendRequest(false)}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold"
                      style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                    >
                      <X size={13} aria-hidden="true" />
                      Decline
                    </button>
                  </div>
                </div>
              ) : friendStatus === 'sent' ? (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="hw-text-muted">
                    Friend request sent
                    {chatMeta.partnerLabel && !chatMeta.canRename
                      ? ` (saved as ${chatMeta.partnerLabel})`
                      : ' — waiting for partner to accept...'}
                  </span>
                  {chatMeta.friendshipId && chatMeta.canRename && !renameOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setRenameOpen(true);
                        setRenameError('');
                      }}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                      style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                    >
                      <Pencil size={11} aria-hidden="true" />
                      Save Name (1x)
                    </button>
                  )}
                </div>
              ) : friendUnlocked ? (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="font-medium" style={{ color: 'var(--hw-accent)' }}>
                    Add Friend unlocked! ({MIN_MESSAGES_FOR_FRIEND}+ messages each)
                  </span>
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={handleSendFriendRequest}
                    className="hw-btn-primary inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold"
                  >
                    <UserPlus size={13} aria-hidden="true" />
                    Add Friend
                  </button>
                </div>
              ) : (
                <span className="hw-text-muted">
                  Friend unlock: You {Math.min(myMessageCount, MIN_MESSAGES_FOR_FRIEND)}/
                  {MIN_MESSAGES_FOR_FRIEND} · Partner{' '}
                  {Math.min(partnerMessageCount, MIN_MESSAGES_FOR_FRIEND)}/{MIN_MESSAGES_FOR_FRIEND}
                </span>
              )}
            </div>

            {renameOpen && chatMeta.friendshipId && chatMeta.canRename && (
              <form
                onSubmit={handleSaveInChatFriendName}
                className="flex flex-wrap items-center gap-1.5 border-t pt-1.5"
                style={{ borderColor: 'var(--hw-border)' }}
              >
                <input
                  type="text"
                  maxLength={30}
                  value={renameDraft}
                  onChange={(e) => {
                    setRenameDraft(e.target.value);
                    if (renameError) setRenameError('');
                  }}
                  placeholder="Save friend name (one time only)..."
                  className="hw-input min-w-0 flex-1 rounded-xl border px-2.5 py-1.5 text-xs"
                  style={{ minHeight: '34px' }}
                />
                <button
                  type="submit"
                  disabled={renameBusy || !renameDraft.trim()}
                  className="hw-btn-primary inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-45"
                >
                  <Check size={12} aria-hidden="true" />
                  {renameBusy ? 'Saving...' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenameOpen(false);
                    setRenameError('');
                  }}
                  className="inline-flex min-h-8 cursor-pointer items-center rounded-full border px-2.5 py-1 text-xs font-semibold"
                  style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                >
                  Cancel
                </button>
                {renameError && (
                  <span className="w-full text-[11px]" style={{ color: 'var(--hw-danger)' }}>
                    {renameError}
                  </span>
                )}
              </form>
            )}
          </div>
        )}

      {!socketConnected && (hasConnectedOnce || serverWaking) && (
        <div
          role="status"
          className="hw-glass flex shrink-0 items-center gap-2 rounded-2xl px-3.5 py-2 text-xs"
          style={{ color: 'var(--hw-warm)' }}
        >
          <Loader2 size={15} className="animate-spin shrink-0" aria-hidden="true" />
          <span>
            {serverWaking
              ? 'Waking up chat server (free server cold start takes ~30–60s)...'
              : 'Connection interrupted. Automatically reconnecting...'}
          </span>
        </div>
      )}

      {moderationWarning && (
        <div
          role="alert"
          className="hw-glass flex shrink-0 items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm"
          style={{ borderColor: 'var(--hw-warm)', color: 'var(--hw-warm)' }}
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{moderationWarning}</span>
        </div>
      )}

      {storageWarning && (
        <div
          role="status"
          className="hw-glass flex shrink-0 items-center gap-2 rounded-2xl px-3.5 py-1.5 text-xs"
          style={{ color: 'var(--hw-warm)' }}
        >
          <HardDrive size={14} className="shrink-0" aria-hidden="true" />
          <span>{storageWarning}</span>
        </div>
      )}

      {/* Read-only on-device chat history viewer (for ended 24h stranger chats or saved friend chats) */}
      {viewingHistoryChat && phase !== 'chatting' ? (
        <div className="relative flex min-h-0 flex-1 flex-col gap-1.5">
          <div className="hw-glass flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  closeReadOnlyHistory();
                  if (viewingHistoryChat.type === 'friend') {
                    navigate('/friends');
                  }
                }}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold"
                style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
              >
                <ArrowLeft size={13} aria-hidden="true" />
                Back
              </button>
              <div>
                <div className="font-bold">
                  {viewingHistoryChat.partnerLabel ||
                    (viewingHistoryChat.type === 'friend' ? 'Friend' : 'Stranger')}{' '}
                  <span className="font-normal hw-text-muted">(Read-only)</span>
                </div>
                <div className="text-[11px] hw-text-muted">
                  {viewingHistoryChat.type === 'friend'
                    ? 'Saved permanently on this device'
                    : formatHoursRemaining(viewingHistoryChat.expiresAt) || 'Auto-deletes 24h after ending'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {!confirmDeleteHistory ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteHistory(true)}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold"
                  style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
                >
                  <Trash2 size={12} aria-hidden="true" />
                  Delete Chat
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const wasFriend = viewingHistoryChat.type === 'friend';
                      await deleteLocalChat(viewingHistoryChat.chatKey);
                      setConfirmDeleteHistory(false);
                      if (wasFriend) navigate('/friends');
                    }}
                    className="min-h-8 cursor-pointer rounded-full px-3 py-1 text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--hw-danger)' }}
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteHistory(false)}
                    className="min-h-8 cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold"
                    style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>

          <div
            ref={messagesScrollRef}
            onScroll={handleMessagesScroll}
            role="log"
            aria-label="Saved chat messages (read-only)"
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-1.5 py-2 sm:px-2"
          >
            {hasOlderMessages && (
              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={loadingOlderMessages}
                  onClick={() => void triggerLoadOlder()}
                  className="hw-glass cursor-pointer rounded-full px-3.5 py-1 text-xs font-semibold hw-text-muted"
                >
                  {loadingOlderMessages ? 'Loading older messages...' : 'Load older messages'}
                </button>
              </div>
            )}

            {messages.length === 0 ? (
              <div className="py-10 text-center text-xs hw-text-muted">
                No saved messages in this chat.
              </div>
            ) : (
              messages.map((msg) => (
                <ChatMessageRow
                  key={msg.id}
                  msg={msg}
                  partnerName={
                    viewingHistoryChat.partnerLabel ||
                    (viewingHistoryChat.type === 'friend' ? 'Friend' : 'Stranger')
                  }
                  disabled
                  isHighlighted={highlightedMsgId === msg.id}
                  isSeen={false}
                  pickerOpen={false}
                  onOpenPicker={() => {}}
                  onClosePicker={() => {}}
                  onReply={() => {}}
                  onReact={() => {}}
                  onScrollToMessage={handleScrollToMessage}
                />
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="hw-glass-input shrink-0 rounded-2xl px-4 py-2 text-center text-[11px] hw-text-muted">
            Chats are saved only on this device. Clearing browser data deletes them.
          </div>
        </div>
      ) : (
        <>
      {/* Main chat stage */}
      {phase === 'idle' && (
        <section className="hw-glass flex flex-1 flex-col items-center justify-center overflow-y-auto rounded-[28px] p-5 text-center sm:p-8">
          <span className="hw-surface-muted inline-flex h-14 w-14 items-center justify-center rounded-2xl">
            <MessageSquareText size={26} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold tracking-tight">Ready to talk?</h1>
          <p className="mt-1.5 max-w-md text-sm hw-text-muted">
            Pick up to 3 optional interests (auto-falls back to random after 15s) or match with any
            verified WUBian right away.
          </p>

          <div className="mt-5 w-full max-w-md space-y-3 text-left">
            <label htmlFor="interest-input" className="block text-xs font-semibold hw-text-muted">
              Optional interests ({interests.length}/{MAX_INTERESTS})
            </label>

            <div className="flex gap-2">
              <input
                id="interest-input"
                type="text"
                maxLength={24}
                value={interestInput}
                disabled={interests.length >= MAX_INTERESTS}
                onChange={(e) => setInterestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addInterest(interestInput);
                  }
                }}
                placeholder="e.g. cse, cricket, music..."
                className="hw-input flex-1 rounded-2xl border px-3.5 py-2 text-sm"
              />
              <button
                type="button"
                disabled={interests.length >= MAX_INTERESTS || !interestInput.trim()}
                onClick={() => addInterest(interestInput)}
                className="inline-flex min-h-12 cursor-pointer items-center gap-1 rounded-2xl border px-4 text-xs font-semibold disabled:opacity-45"
                style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
              >
                <Plus size={15} aria-hidden="true" />
                Add
              </button>
            </div>

            {interests.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {interests.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--hw-accent)',
                      color: 'var(--hw-accent-contrast)',
                    }}
                  >
                    #{tag}
                    <button
                      type="button"
                      onClick={() => removeInterest(tag)}
                      aria-label={`Remove interest ${tag}`}
                      className="cursor-pointer opacity-85 hover:opacity-100"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_INTERESTS.map((label) => {
                const lower = label.toLowerCase();
                const selected = interests.includes(lower);
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={selected || interests.length >= MAX_INTERESTS}
                    onClick={() => addInterest(lower)}
                    className="hw-surface-muted cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-40"
                  >
                    + {label}
                  </button>
                );
              })}
            </div>
          </div>

          {inputError && (
            <p role="alert" className="mt-3 text-xs font-medium" style={{ color: 'var(--hw-danger)' }}>
              {inputError}
            </p>
          )}

          <button
            type="button"
            onClick={handleFindMatch}
            disabled={!socketConnected}
            className="hw-btn-primary mt-6 inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full px-7 py-3 text-sm font-bold disabled:opacity-50"
          >
            <Search size={18} aria-hidden="true" />
            {interests.length > 0 ? 'Match by Interests' : 'Find a Random WUBian'}
          </button>

          <p className="mt-4 text-[11px] hw-text-muted">
            Chats are saved only on this device. Clearing browser data deletes them.
          </p>

          {recentStrangerChats.length > 0 && (
            <div className="mt-5 w-full max-w-md space-y-2 text-left">
              <div className="flex items-center gap-1.5 text-xs font-semibold hw-text-muted">
                <History size={13} aria-hidden="true" />
                <span>Recent Ended Stranger Chats (Read-only · 24h)</span>
              </div>
              <div className="space-y-1.5">
                {recentStrangerChats.map((c) => (
                  <button
                    key={c.chatKey}
                    type="button"
                    onClick={() => void openReadOnlyHistory(c)}
                    className="hw-surface-muted flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs transition-opacity hover:opacity-85"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">
                        {c.partnerLabel || 'Stranger'} · {c.messageCount || 0} msgs
                      </div>
                      <div className="truncate hw-text-muted">
                        {c.lastMessagePreview || 'Open read-only chat'}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] hw-text-muted">
                      {formatHoursRemaining(c.expiresAt)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {phase === 'searching' && (
        <section className="hw-glass flex flex-1 flex-col items-center justify-center rounded-[28px] p-6 text-center sm:p-10">
          <Loader2
            size={34}
            className="animate-spin"
            style={{ color: 'var(--hw-accent)' }}
            aria-hidden="true"
          />
          <h2 className="mt-4 text-xl font-bold">
            {searchInterests.length > 0 && !interestFallbackActive
              ? 'Matching shared interests...'
              : 'Looking for a fellow WUBian...'}
          </h2>
          <p className="mt-1.5 max-w-md text-sm hw-text-muted">
            {searchInterests.length > 0 && !interestFallbackActive
              ? `Searching for: ${searchInterests.join(', ')}. Falls back to random chat after 15 seconds.`
              : statusBanner || 'Hang tight — matching you as soon as another student joins.'}
          </p>
          <button
            type="button"
            onClick={handleCancelSearch}
            className="mt-6 min-h-11 cursor-pointer rounded-full border px-6 py-2.5 text-sm font-semibold transition-opacity hover:opacity-80"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            Cancel Search
          </button>
        </section>
      )}

      {(phase === 'chatting' || phase === 'ended') && (
        <div className="relative flex min-h-0 flex-1 flex-col gap-1.5">
          {/* Mobile-only auto-hiding sticky glass controls bar during active chat:
              Hidden by default on phones; slides in smoothly when scrolling up (or tapping mini pill) */}
          {phase === 'chatting' && (
            <div className="md:hidden">
              <div
                aria-hidden={!controlsVisible}
                className="pointer-events-none absolute inset-x-0 top-0 z-20 transition-all duration-200 ease-out"
                style={{
                  transform: controlsVisible ? 'translateY(0)' : 'translateY(-115%)',
                  opacity: controlsVisible ? 1 : 0,
                }}
              >
                <div className={controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'}>
                  {renderControlsBar(true)}
                </div>
              </div>

              {!controlsVisible && (
                <div className="pointer-events-none absolute inset-x-0 top-1 z-10 flex justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setControlsVisible(true)}
                    aria-label="Show chat controls (End, Report, Block)"
                    className="hw-glass pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold hw-text-muted transition-opacity hover:opacity-100"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: socketConnected ? 'var(--hw-accent)' : 'var(--hw-warm)',
                      }}
                    />
                    <span>{statusText}</span>
                    <span>·</span>
                    <span>Controls</span>
                    <ChevronDown size={12} aria-hidden="true" />
                  </button>
                  {session.voiceEnabled !== false && voice.voiceState === 'off' && (
                    <button
                      type="button"
                      onClick={() => void voice.requestVoice()}
                      disabled={!socketConnected}
                      aria-label="Request push-to-talk voice"
                      className="hw-glass pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-100 disabled:opacity-45"
                      style={{ color: 'var(--hw-accent)' }}
                    >
                      <Radio size={11} aria-hidden="true" />
                      <span>Voice</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Scrollable message feed */}
          <div
            ref={messagesScrollRef}
            onScroll={handleMessagesScroll}
            role="log"
            aria-live="polite"
            aria-label="Chat messages"
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-1.5 pt-8 pb-2 sm:px-2 md:pt-2"
          >
            {hasOlderMessages && (
              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={loadingOlderMessages}
                  onClick={() => void triggerLoadOlder()}
                  className="hw-glass cursor-pointer rounded-full px-3.5 py-1 text-xs font-semibold hw-text-muted"
                >
                  {loadingOlderMessages ? 'Loading older messages...' : 'Load older messages'}
                </button>
              </div>
            )}

            {statusBanner && (
              <div
                className="hw-glass mx-auto max-w-md rounded-2xl px-3.5 py-2 text-center text-xs font-medium"
                style={partnerReconnecting ? { color: 'var(--hw-warm)' } : undefined}
              >
                {statusBanner}
              </div>
            )}

            {messages.length === 0 && phase === 'chatting' && (
              <div className="py-10 text-center text-xs hw-text-muted">
                Say hi! Swipe any message sideways to reply, or tap a message to react.
              </div>
            )}

            {messages.map((msg) => (
              <ChatMessageRow
                key={msg.id}
                msg={msg}
                partnerName={partnerName}
                disabled={phase !== 'chatting'}
                isHighlighted={highlightedMsgId === msg.id}
                isSeen={msg.sender === 'me' && msg.id === partnerLastSeenMessageId}
                pickerOpen={openPickerMsgId === msg.id}
                onOpenPicker={(id) => setOpenPickerMsgId(id)}
                onClosePicker={() => setOpenPickerMsgId(null)}
                onReply={handleSelectReply}
                onReact={handleReact}
                onScrollToMessage={handleScrollToMessage}
              />
            ))}

            {partnerTyping && phase === 'chatting' && (
              <div className="flex items-start">
                <div className="hw-bubble-partner rounded-2xl px-3.5 py-2 text-xs italic hw-text-muted">
                  {partnerName} is typing...
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Compact pinned glass composer that hugs the mobile keyboard cleanly */}
          {phase === 'ended' ? (
            <div className="hw-glass-input flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-[22px] px-4 py-2.5">
              <div className="text-xs sm:text-sm">
                <span className="font-medium hw-text-muted">Conversation ended (read-only).</span>
                <div className="text-[11px] hw-text-muted">
                  {isFriendChat
                    ? 'Saved on this device only. Clearing browser data deletes it.'
                    : 'Saved on this device for 24h, then auto-deleted.'}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPhase('idle')}
                  className="min-h-10 cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold sm:text-sm"
                  style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                >
                  Edit Interests
                </button>
                <button
                  type="button"
                  onClick={handleFindMatch}
                  disabled={!socketConnected}
                  className="hw-btn-primary inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold disabled:opacity-50 sm:text-sm"
                >
                  <Search size={15} aria-hidden="true" />
                  Find New Match
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSendMessage}
              className="hw-glass-input shrink-0 rounded-[22px] p-2 sm:p-2.5"
            >
              {/* Quoted reply preview above input */}
              {replyingTo && (
                <div
                  className="hw-pop-in mb-1.5 flex items-center justify-between gap-2 rounded-2xl border-l-3 px-3 py-1.5 text-xs"
                  style={{
                    borderLeftColor: 'var(--hw-accent)',
                    backgroundColor: 'var(--hw-surface-muted)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div
                      className="flex items-center gap-1 font-semibold"
                      style={{ color: 'var(--hw-accent)' }}
                    >
                      <Reply size={12} aria-hidden="true" />
                      <span>
                        Replying to {replyingTo.sender === 'me' ? 'yourself' : partnerName}
                      </span>
                    </div>
                    <p className="truncate hw-text-muted">{renderRichEmojiText(replyingTo.text)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    aria-label="Cancel reply"
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full hw-text-muted hover:opacity-80"
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </div>
              )}

              {inputError && (
                <div
                  role="alert"
                  className="mb-1.5 flex items-center gap-1.5 px-1 text-xs font-medium"
                  style={{ color: 'var(--hw-danger)' }}
                >
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>{inputError}</span>
                </div>
              )}

              <div className="flex items-end gap-2">
                {!isFriendChat && (
                  <button
                    type="button"
                    onClick={handleNextButtonClick}
                    disabled={!socketConnected}
                    aria-label={nextConfirming ? 'Confirm next match' : 'Skip to next match'}
                    className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-2xl border px-3 text-xs font-bold transition-colors disabled:opacity-45"
                    style={
                      nextConfirming
                        ? {
                            backgroundColor: 'var(--hw-warm)',
                            borderColor: 'var(--hw-warm)',
                            color: '#ffffff',
                          }
                        : {
                            borderColor: 'var(--hw-border)',
                            color: 'var(--hw-text)',
                          }
                    }
                  >
                    <SkipForward size={14} aria-hidden="true" />
                    <span>{nextConfirming ? 'Sure?' : 'Next'}</span>
                  </button>
                )}

                <div className="flex-1">
                  <label htmlFor="chat-composer" className="visually-hidden">
                    Write a message
                  </label>
                  <textarea
                    ref={inputRef}
                    id="chat-composer"
                    name="message"
                    rows={1}
                    maxLength={MAX_MESSAGE_LENGTH}
                    value={draft}
                    onFocus={() => {
                      setComposerFocused(true);
                      setControlsVisible(false);
                    }}
                    onBlur={() => setComposerFocused(false)}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder="Message..."
                    enterKeyHint="send"
                    className="hw-input block w-full resize-none rounded-2xl border px-3.5 py-2.5"
                    style={{ minHeight: '44px' }}
                  />
                </div>
                <button
                  type="submit"
                  onMouseDown={(e) => e.preventDefault()}
                  aria-disabled={!socketConnected || draft.trim().length === 0}
                  aria-label="Send message"
                  className={`hw-btn-primary inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl transition-opacity ${
                    !socketConnected || draft.trim().length === 0 ? 'opacity-45' : ''
                  }`}
                >
                  <Send size={17} aria-hidden="true" />
                </button>
              </div>

              {!composerFocused && (
                <div className="mt-1 flex items-center justify-between px-1 text-[11px] hw-text-muted">
                  <span>Swipe to reply · Tap a message to react</span>
                  <span>
                    {draft.length}/{MAX_MESSAGE_LENGTH}
                  </span>
                </div>
              )}
            </form>
          )}
        </div>
      )}

      <ReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        onReported={(res) => {
          void voice.stopVoice('reported');
          if (res?.blocked) {
            if (chatMeta.friendshipId) {
              void deleteFriendHistory(chatMeta.friendshipId);
            } else if (chatMeta.chatId) {
              void deleteLocalChat(makeStrangerChatKey(chatMeta.chatId));
            }
            setPhase('ended');
            setCanSafetyAct(false);
            setReplyingTo(null);
            setStatusBanner('Report submitted and user blocked.');
          }
        }}
      />

      <BlockConfirmDialog open={blockDialogOpen} onClose={() => setBlockDialogOpen(false)} />

      <OnlyTwoUsersDialog
        open={onlyTwoUsersOpen}
        onClose={() => setOnlyTwoUsersOpen(false)}
        onEndChat={handleEndChat}
      />
        </>
      )}
    </div>
  );
}
