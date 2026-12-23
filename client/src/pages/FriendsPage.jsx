import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Users,
  MessageSquareText,
  UserMinus,
  ShieldBan,
  Info,
  Clock,
  Check,
  X,
  AlertCircle,
  Loader2,
  Pencil,
  History,
  Trash2,
  Settings,
} from 'lucide-react';
import { useSession } from '../context/SessionContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { BlockConfirmDialog } from '../components/BlockConfirmDialog.jsx';
import { ActionConfirmDialog } from '../components/ActionConfirmDialog.jsx';
import { SettingsDialog } from '../components/SettingsDialog.jsx';
import {
  deleteFriendHistory,
  listSavedChats,
  subscribeHistoryChanged,
} from '../storage/chatHistoryDb.js';

export function FriendsPage() {
  const { session } = useSession();
  const {
    socketConnected,
    phase,
    chatMeta,
    friends,
    friendsLoading,
    incomingInvites,
    outgoingInvites,
    inviteNotice,
    setInviteNotice,
    refreshFriends,
    emitWithAck,
    openReadOnlyHistory,
  } = useSocket();
  const navigate = useNavigate();

  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savedFriendChats, setSavedFriendChats] = useState({});
  const [settingsFriend, setSettingsFriend] = useState(null);
  const [pendingConfirm, setPendingConfirm] = useState(null); // { type: 'remove' | 'block', friend }
  const prevPhaseRef = useRef(phase);

  useEffect(() => {
    if (!session.loading && !session.gateVerified && !session.banned && !session.maintenanceMode) {
      navigate('/gate', { replace: true });
    }
  }, [session.loading, session.gateVerified, session.banned, session.maintenanceMode, navigate]);

  useEffect(() => {
    if (session.gateVerified) {
      void refreshFriends();
    }
  }, [session.gateVerified, refreshFriends]);

  useEffect(() => {
    let active = true;
    const loadFriendChats = async () => {
      const chats = await listSavedChats({ type: 'friend' });
      if (!active) return;
      const map = {};
      for (const c of chats) {
        if (c.friendshipId) map[String(c.friendshipId)] = c;
      }
      setSavedFriendChats(map);
    };
    void loadFriendChats();
    const unsub = subscribeHistoryChanged(() => void loadFriendChats());
    return () => {
      active = false;
      unsub();
    };
  }, [friends.length]);

  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (prev !== 'chatting' && phase === 'chatting' && chatMeta?.type === 'friend') {
      navigate('/chat');
    }
  }, [phase, chatMeta?.type, navigate]);

  async function handleInvite(friendshipId) {
    setActionError('');
    setInviteNotice('');
    setBusyId(friendshipId);
    const res = await emitWithAck('friend:invite', { friendshipId });
    setBusyId(null);
    if (!res.ok) {
      setActionError(res.error || 'Could not send chat invite.');
    }
  }

  async function handleRespondInvite(inviteId, accept) {
    setActionError('');
    setInviteNotice('');
    const res = await emitWithAck('friend:invite_respond', { inviteId, accept });
    if (!res.ok) {
      setActionError(res.error || 'Could not respond to invite.');
    } else if (accept) {
      navigate('/chat');
    }
  }

  async function handleCancelInvite(inviteId) {
    setActionError('');
    await emitWithAck('friend:invite_cancel', { inviteId });
  }

  async function handleRenameFriend(e, friendshipId) {
    e?.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setActionError('Please enter a name for your friend.');
      return;
    }
    setActionError('');
    setBusyId(friendshipId);
    try {
      const res = await fetch(`/api/friends/${friendshipId}/rename`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data?.error || 'Could not rename friend.');
        return;
      }
      setRenamingId(null);
      setRenameDraft('');
      setInviteNotice(`Saved friend name as "${data.label}".`);
      await refreshFriends();
    } catch {
      setActionError('Network error while renaming friend.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveFriend(friendshipId) {
    setActionError('');
    setBusyId(friendshipId);
    try {
      const res = await fetch(`/api/friends/${friendshipId}/remove`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data?.error || 'Could not remove friend.');
        return;
      }
      await deleteFriendHistory(friendshipId);
      await refreshFriends();
    } catch {
      setActionError('Network error while removing friend.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleBlockFriend(friendshipId) {
    setActionError('');
    setBusyId(friendshipId);
    try {
      const res = await fetch(`/api/friends/${friendshipId}/block`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data?.error || 'Could not block user.');
        return;
      }
      await deleteFriendHistory(friendshipId);
      await refreshFriends();
      setBlockDialogOpen(true);
    } catch {
      setActionError('Network error while blocking user.');
    } finally {
      setBusyId(null);
    }
  }

  if (session.loading) {
    return (
      <div className="hw-glass rounded-[28px] p-8 text-center">
        <Loader2 size={24} className="mx-auto animate-spin" style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
        <p className="mt-3 text-sm hw-text-muted">Loading friends...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Friends</h1>
          <p className="mt-1 text-sm hw-text-muted">
            Chat again when both of you are online. Chats are saved only on this device. Clearing
            browser data deletes them.
          </p>
        </div>
        <Link
          to="/chat"
          className="hw-btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 py-2 text-sm font-bold no-underline"
        >
          <MessageSquareText size={16} aria-hidden="true" />
          Go to Chat
        </Link>
      </div>

      {phase === 'chatting' && (
        <div className="hw-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-4 text-sm">
          <span className="font-semibold">
            You currently have an active chat running. End it first to invite another friend.
          </span>
          <Link
            to="/chat"
            className="hw-btn-primary inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold no-underline"
          >
            <MessageSquareText size={14} aria-hidden="true" />
            Return to Chat
          </Link>
        </div>
      )}

      {/* Required Privacy Trade-Off notice */}
      <div className="hw-glass flex items-start gap-3 rounded-3xl p-4 text-xs sm:text-sm">
        <Info
          size={18}
          className="mt-0.5 shrink-0"
          style={{ color: 'var(--hw-warm)' }}
          aria-hidden="true"
        />
        <p className="leading-relaxed hw-text-muted">
          <strong style={{ color: 'var(--hw-text)' }}>Privacy trade-off:</strong> Your friends and
          blocks are tied only to this browser&apos;s anonymous cookie. Clearing browser data, using
          private/incognito mode, or switching to a new device creates a brand-new anonymous
          identity — old friendships and blocks do <strong>not</strong> carry over, so a previously
          blocked person can be matched again.
        </p>
      </div>

      {actionError && (
        <div
          role="alert"
          className="hw-glass flex items-start gap-2 rounded-2xl p-3.5 text-sm"
          style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
        >
          <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {inviteNotice && (
        <div role="status" className="hw-glass rounded-2xl p-3.5 text-sm">
          {inviteNotice}
        </div>
      )}

      {/* Incoming chat invites */}
      {incomingInvites.length > 0 && (
        <section className="hw-glass space-y-3 rounded-3xl p-5">
          <h2 className="text-base font-bold">Incoming Friend Chat Invites</h2>
          {incomingInvites.map((inv) => (
            <div
              key={inv.inviteId}
              className="hw-surface-muted flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5"
            >
              <div>
                <div className="text-sm font-bold">{inv.label} invited you to chat</div>
                <div className="text-xs hw-text-muted">Expires in 30 seconds · Private 1-to-1 room</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRespondInvite(inv.inviteId, true)}
                  className="hw-btn-primary inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
                >
                  <Check size={15} aria-hidden="true" />
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => handleRespondInvite(inv.inviteId, false)}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold"
                  style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                >
                  <X size={15} aria-hidden="true" />
                  Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Outgoing chat invites */}
      {outgoingInvites.length > 0 && (
        <section className="hw-glass space-y-3 rounded-3xl p-5">
          <h2 className="text-base font-bold">Waiting for Response</h2>
          {outgoingInvites.map((inv) => (
            <div
              key={inv.inviteId}
              className="hw-surface-muted flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5"
            >
              <div className="flex items-center gap-2 text-sm">
                <Clock size={16} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
                <span>
                  Invited <strong>{inv.label}</strong> to chat (30s timeout)...
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCancelInvite(inv.inviteId)}
                className="min-h-9 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
              >
                Cancel Invite
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Friends list */}
      <section className="hw-glass rounded-[28px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Users size={18} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
            Your Campus Friends ({friends.length})
          </h2>
          {!socketConnected && <span className="text-xs hw-text-muted">Connecting...</span>}
        </div>

        {friendsLoading && friends.length === 0 ? (
          <p className="mt-4 text-sm hw-text-muted">Loading friend list...</p>
        ) : friends.length === 0 ? (
          <div className="hw-surface-muted mt-4 rounded-2xl p-6 text-center">
            <p className="text-sm font-semibold">No friends yet</p>
            <p className="mt-1.5 text-xs leading-relaxed hw-text-muted">
              Start a random chat and exchange at least <strong>5 messages each</strong> in the
              same conversation to unlock the <strong>Add Friend</strong> button.
            </p>
          </div>
        ) : (
          <ul className="mt-4 space-y-3 list-none p-0 m-0">
            {friends.map((friend) => {
              const hasOutgoing = outgoingInvites.some(
                (i) => i.friendshipId === friend.friendshipId
              );
              const canInvite =
                socketConnected &&
                friend.online &&
                !friend.inChat &&
                phase !== 'chatting' &&
                !hasOutgoing &&
                busyId !== friend.friendshipId;

              const isRenaming = renamingId === friend.friendshipId;
              const localHistory = savedFriendChats[friend.friendshipId] || null;
              const isSavingEnabled = Boolean(localHistory?.saveEnabled);

              return (
                <li
                  key={friend.friendshipId}
                  className="hw-surface-muted flex flex-col gap-3 rounded-2xl p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{
                          backgroundColor: friend.online
                            ? friend.inChat
                              ? 'var(--hw-warm)'
                              : 'var(--hw-accent)'
                            : 'var(--hw-border)',
                        }}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold">{friend.label}</span>
                          <button
                            type="button"
                            onClick={() => setSettingsFriend(friend)}
                            aria-label={`Chat settings for ${friend.label}`}
                            title="Friend chat settings (save / delete chat)"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border hw-text-muted transition-opacity hover:opacity-80"
                            style={{ borderColor: 'var(--hw-border)' }}
                          >
                            <Settings size={13} aria-hidden="true" />
                          </button>
                        </div>
                        <div className="text-xs hw-text-muted">
                          {friend.online
                            ? friend.inChat
                              ? 'Online · In another chat'
                              : 'Online · Available to chat'
                            : 'Offline'}
                          {isSavingEnabled
                            ? ` · Saving on${(localHistory?.messageCount || 0) > 0 ? ` (${localHistory.messageCount} msgs)` : ''}`
                            : (localHistory?.messageCount || 0) > 0
                              ? ` · ${localHistory.messageCount} saved msgs`
                              : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!canInvite}
                        onClick={() => handleInvite(friend.friendshipId)}
                        className="hw-btn-primary inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold disabled:opacity-45"
                      >
                        <MessageSquareText size={14} aria-hidden="true" />
                        {hasOutgoing ? 'Invited...' : 'Invite to Chat'}
                      </button>
                      {localHistory && (localHistory.messageCount || 0) > 0 && phase !== 'chatting' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await openReadOnlyHistory({
                              ...localHistory,
                              partnerLabel: friend.label,
                            });
                            navigate('/chat');
                          }}
                          className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-full border px-3 py-2 text-xs font-semibold"
                          style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                        >
                          <History size={13} aria-hidden="true" />
                          <span>History</span>
                        </button>
                      )}
                      {friend.canRename && !isRenaming && (
                        <button
                          type="button"
                          disabled={busyId === friend.friendshipId}
                          onClick={() => {
                            setRenamingId(friend.friendshipId);
                            setRenameDraft('');
                            setActionError('');
                          }}
                          aria-label={`Rename ${friend.label} once`}
                          title="Save custom name (one time only)"
                          className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-full border px-3 py-2 text-xs font-semibold"
                          style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                        >
                          <Pencil size={13} aria-hidden="true" />
                          <span>Rename (1x)</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === friend.friendshipId}
                        onClick={() => setPendingConfirm({ type: 'remove', friend })}
                        aria-label={`Remove ${friend.label}`}
                        title="Remove friend"
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-full border px-3 py-2 text-xs font-semibold"
                        style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                      >
                        <UserMinus size={14} aria-hidden="true" />
                        <span className="hidden sm:inline">Remove</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === friend.friendshipId}
                        onClick={() => setPendingConfirm({ type: 'block', friend })}
                        aria-label={`Block ${friend.label}`}
                        title="Block user"
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-full border px-3 py-2 text-xs font-semibold"
                        style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
                      >
                        <ShieldBan size={14} aria-hidden="true" />
                        <span className="hidden sm:inline">Block</span>
                      </button>
                    </div>
                  </div>

                  {isRenaming && (
                    <form
                      onSubmit={(e) => handleRenameFriend(e, friend.friendshipId)}
                      className="flex flex-wrap items-center gap-2 border-t pt-3"
                      style={{ borderColor: 'var(--hw-border)' }}
                    >
                      <input
                        type="text"
                        maxLength={30}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        placeholder="Enter friend name (can only be saved once)..."
                        className="hw-input min-w-0 flex-1 rounded-xl border px-3 py-2 text-xs sm:text-sm"
                        style={{ minHeight: '38px' }}
                      />
                      <button
                        type="submit"
                        disabled={busyId === friend.friendshipId || !renameDraft.trim()}
                        className="hw-btn-primary inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold disabled:opacity-45"
                      >
                        <Check size={13} aria-hidden="true" />
                        Save Name
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(null);
                          setRenameDraft('');
                        }}
                        className="inline-flex min-h-9 cursor-pointer items-center rounded-full border px-3 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                      >
                        Cancel
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ActionConfirmDialog
        open={Boolean(pendingConfirm)}
        title={
          pendingConfirm?.type === 'block'
            ? `Block ${pendingConfirm?.friend?.label || 'this user'}?`
            : `Unfriend ${pendingConfirm?.friend?.label || 'this friend'}?`
        }
        message={
          pendingConfirm?.type === 'block'
            ? 'Are you sure you want to block this user? This removes them from your friends list, deletes any saved chat on this device, and prevents future matching.'
            : 'Are you sure you want to unfriend this user? Their saved chat history on this device will also be deleted.'
        }
        confirmLabel={pendingConfirm?.type === 'block' ? 'Yes, Block' : 'Yes, Unfriend'}
        busy={Boolean(pendingConfirm && busyId === pendingConfirm.friend?.friendshipId)}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={async () => {
          const target = pendingConfirm;
          setPendingConfirm(null);
          if (!target?.friend?.friendshipId) return;
          if (target.type === 'block') {
            await handleBlockFriend(target.friend.friendshipId);
          } else {
            await handleRemoveFriend(target.friend.friendshipId);
          }
        }}
      />

      <BlockConfirmDialog open={blockDialogOpen} onClose={() => setBlockDialogOpen(false)} />

      <SettingsDialog
        open={Boolean(settingsFriend)}
        friend={settingsFriend}
        onClose={() => setSettingsFriend(null)}
      />
    </div>
  );
}
