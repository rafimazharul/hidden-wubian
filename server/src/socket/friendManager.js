import crypto from 'node:crypto';
import { getFriendLabelForUser, makeFriendLabel } from '../utils/friendLabel.js';

export const FRIEND_INVITE_TIMEOUT_MS = 30 * 1000;
export const MAX_FRIEND_INVITES_WITHOUT_ACCEPT = 3;
const MAX_INVITE_COUNT_ENTRIES = 2000;

export class FriendInviteManager {
  constructor({
    chatManager,
    verifyFriendshipAndUnblocked,
    inviteTimeoutMs = FRIEND_INVITE_TIMEOUT_MS,
  }) {
    this.chatManager = chatManager;
    this.verifyFriendshipAndUnblocked = verifyFriendshipAndUnblocked;
    this.inviteTimeoutMs = inviteTimeoutMs;

    // inviteId -> { id, friendshipId, fromId, toId, labelForFrom, labelForTo, createdAt, expiresAt, timer }
    this.pendingInvites = new Map();
    // `${fromId}:${toId}` -> number of unaccepted invites sent
    this.unacceptedInviteCounts = new Map();
  }

  getPendingForUser(anonId) {
    const incoming = [];
    const outgoing = [];
    for (const inv of this.pendingInvites.values()) {
      if (inv.toId === anonId) {
        incoming.push({
          inviteId: inv.id,
          friendshipId: inv.friendshipId,
          label: inv.labelForTo,
          expiresAt: inv.expiresAt,
        });
      } else if (inv.fromId === anonId) {
        outgoing.push({
          inviteId: inv.id,
          friendshipId: inv.friendshipId,
          label: inv.labelForFrom,
          expiresAt: inv.expiresAt,
        });
      }
    }
    return { incoming, outgoing };
  }

  async sendInvite(fromId, friendshipId) {
    if (!this.chatManager.isUserOnline(fromId)) {
      return { ok: false, error: 'You are not connected.' };
    }

    if (this.chatManager.userActiveChat.has(fromId)) {
      return { ok: false, error: 'End your current chat before inviting a friend.' };
    }

    const check = await this.verifyFriendshipAndUnblocked(fromId, friendshipId);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }

    const toId = check.friendId;
    if (!this.chatManager.isUserOnline(toId)) {
      return { ok: false, error: 'This friend is currently offline.' };
    }

    if (this.chatManager.userActiveChat.has(toId)) {
      return { ok: false, error: 'This friend is currently in another chat.' };
    }

    // Prevent duplicate pending invites between the same pair
    for (const existing of this.pendingInvites.values()) {
      if (
        (existing.fromId === fromId && existing.toId === toId) ||
        (existing.fromId === toId && existing.toId === fromId)
      ) {
        return { ok: false, error: 'There is already a pending chat invite between you two.' };
      }
    }

    const pairCountKey = `${fromId}:${toId}`;
    const sentCount = this.unacceptedInviteCounts.get(pairCountKey) || 0;
    if (sentCount >= MAX_FRIEND_INVITES_WITHOUT_ACCEPT) {
      return {
        ok: false,
        limitReached: true,
        error: `You can send at most ${MAX_FRIEND_INVITES_WITHOUT_ACCEPT} chat invites without acceptance.`,
      };
    }
    if (this.unacceptedInviteCounts.size >= MAX_INVITE_COUNT_ENTRIES) {
      const oldest = this.unacceptedInviteCounts.keys().next().value;
      if (oldest !== undefined) this.unacceptedInviteCounts.delete(oldest);
    }
    this.unacceptedInviteCounts.set(pairCountKey, sentCount + 1);

    // Stop searching in random queue if user was waiting
    this.chatManager.leaveQueue(fromId);

    const inviteId = crypto.randomBytes(10).toString('hex');
    const now = Date.now();
    const expiresAt = new Date(now + this.inviteTimeoutMs).toISOString();
    const fallbackLabel = makeFriendLabel(friendshipId);
    const labelForFrom = check.friendship
      ? getFriendLabelForUser(check.friendship, fromId)
      : fallbackLabel;
    const labelForTo = check.friendship
      ? getFriendLabelForUser(check.friendship, toId)
      : fallbackLabel;

    const timer = setTimeout(() => {
      const inv = this.pendingInvites.get(inviteId);
      if (!inv) return;
      this.pendingInvites.delete(inviteId);
      this.chatManager.emitToUser(inv.fromId, 'friend:invite_timeout', {
        inviteId,
        friendshipId: inv.friendshipId,
        label: inv.labelForFrom,
      });
      this.chatManager.emitToUser(inv.toId, 'friend:invite_timeout', {
        inviteId,
        friendshipId: inv.friendshipId,
        label: inv.labelForTo,
      });
    }, this.inviteTimeoutMs);
    timer.unref?.();

    const invite = {
      id: inviteId,
      friendshipId: String(friendshipId),
      fromId,
      toId,
      labelForFrom,
      labelForTo,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      timer,
    };

    this.pendingInvites.set(inviteId, invite);

    this.chatManager.emitToUser(fromId, 'friend:invite_sent', {
      inviteId,
      friendshipId: invite.friendshipId,
      label: labelForFrom,
      expiresAt,
    });
    this.chatManager.emitToUser(toId, 'friend:invite_received', {
      inviteId,
      friendshipId: invite.friendshipId,
      label: labelForTo,
      expiresAt,
    });

    return { ok: true, inviteId, expiresAt };
  }

  async respondToInvite(responderId, inviteId, accept) {
    const invite = this.pendingInvites.get(inviteId);
    if (!invite) {
      return { ok: false, error: 'This chat invite has expired or was already handled.' };
    }

    // Strictly enforce that only the actual recipient can respond
    if (invite.toId !== responderId) {
      return { ok: false, error: 'You are not authorized to respond to this invite.' };
    }

    clearTimeout(invite.timer);
    this.pendingInvites.delete(inviteId);

    if (!accept) {
      this.chatManager.emitToUser(invite.fromId, 'friend:invite_declined', {
        inviteId,
        friendshipId: invite.friendshipId,
        label: invite.labelForFrom,
      });
      this.chatManager.emitToUser(invite.toId, 'friend:invite_cleared', {
        inviteId,
        friendshipId: invite.friendshipId,
      });
      return { ok: true, accepted: false };
    }

    // Re-verify friendship and blocks before joining private friend:<friendshipId> room
    const check = await this.verifyFriendshipAndUnblocked(responderId, invite.friendshipId);
    if (!check.ok || check.friendId !== invite.fromId) {
      this.chatManager.emitToUser(invite.fromId, 'friend:invite_cleared', { inviteId });
      this.chatManager.emitToUser(invite.toId, 'friend:invite_cleared', { inviteId });
      return { ok: false, error: check.error || 'Friendship is no longer valid.' };
    }

    if (!this.chatManager.isUserOnline(invite.fromId) || !this.chatManager.isUserOnline(invite.toId)) {
      this.chatManager.emitToUser(invite.toId, 'friend:invite_cleared', { inviteId });
      return { ok: false, error: 'Your friend went offline before the chat could start.' };
    }

    if (
      this.chatManager.userActiveChat.has(invite.fromId) ||
      this.chatManager.userActiveChat.has(invite.toId)
    ) {
      this.chatManager.emitToUser(invite.toId, 'friend:invite_cleared', { inviteId });
      return { ok: false, error: 'One of you is already in an active chat.' };
    }

    // Cancel any other pending invites involving either participant and clear random queues
    this.cancelAllForUser(invite.fromId, 'busy');
    this.cancelAllForUser(invite.toId, 'busy');
    this.chatManager.leaveQueue(invite.fromId);
    this.chatManager.leaveQueue(invite.toId);

    this.chatManager.emitToUser(invite.fromId, 'friend:invite_cleared', { inviteId });
    this.chatManager.emitToUser(invite.toId, 'friend:invite_cleared', { inviteId });

    // Accepted! Reset unaccepted invite counters for this pair
    this.unacceptedInviteCounts.delete(`${invite.fromId}:${invite.toId}`);
    this.unacceptedInviteCounts.delete(`${invite.toId}:${invite.fromId}`);

    const freshLabelForFrom = check.friendship
      ? getFriendLabelForUser(check.friendship, invite.fromId)
      : invite.labelForFrom;
    const freshLabelForTo = check.friendship
      ? getFriendLabelForUser(check.friendship, invite.toId)
      : invite.labelForTo;

    const session = await this.chatManager.startSession(
      invite.fromId,
      invite.toId,
      'friend',
      invite.friendshipId,
      {
        partnerLabel: freshLabelForFrom,
        partnerLabels: {
          [invite.fromId]: freshLabelForFrom,
          [invite.toId]: freshLabelForTo,
        },
      }
    );

    if (!session) {
      return { ok: false, error: 'Could not start friend chat.' };
    }

    return { ok: true, accepted: true, chatId: session.id, roomName: session.roomName };
  }

  cancelInvite(senderId, inviteId) {
    const invite = this.pendingInvites.get(inviteId);
    if (!invite || invite.fromId !== senderId) {
      return { ok: false, error: 'Invite not found.' };
    }
    clearTimeout(invite.timer);
    this.pendingInvites.delete(inviteId);

    this.chatManager.emitToUser(invite.fromId, 'friend:invite_cleared', { inviteId });
    this.chatManager.emitToUser(invite.toId, 'friend:invite_cleared', {
      inviteId,
      reason: 'cancelled',
    });
    return { ok: true };
  }

  cancelAllForUser(anonId, reason = 'offline') {
    for (const [id, invite] of this.pendingInvites.entries()) {
      if (invite.fromId === anonId || invite.toId === anonId) {
        clearTimeout(invite.timer);
        this.pendingInvites.delete(id);
        const otherId = invite.fromId === anonId ? invite.toId : invite.fromId;
        this.chatManager.emitToUser(otherId, 'friend:invite_cleared', {
          inviteId: id,
          reason,
        });
        this.chatManager.emitToUser(anonId, 'friend:invite_cleared', {
          inviteId: id,
          reason,
        });
      }
    }
  }

  clearAllTimers() {
    for (const inv of this.pendingInvites.values()) {
      clearTimeout(inv.timer);
    }
    this.pendingInvites.clear();
  }
}
