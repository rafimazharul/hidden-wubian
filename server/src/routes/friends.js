import express from 'express';
import mongoose from 'mongoose';
import { Block, Friendship } from '../models/index.js';
import { ensureAnonIdentity, requireGateVerified } from '../middleware/anonIdentity.js';
import { makeFriendLabel } from '../utils/friendLabel.js';

export function createFriendsRouter({ getChatManager, getFriendInviteManager } = {}) {
  const router = express.Router();

  // List all accepted friends with live online / inChat status (never leaks raw anonIds)
  router.get('/', ensureAnonIdentity, requireGateVerified, async (req, res, next) => {
    try {
      const anonId = req.anonId;
      const friendships = await Friendship.find({
        status: 'accepted',
        $or: [{ userA: anonId }, { userB: anonId }],
      })
        .sort({ acceptedAt: -1, updatedAt: -1 })
        .lean();

      const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
      const inviteManager =
        typeof getFriendInviteManager === 'function' ? getFriendInviteManager() : null;

      const friends = friendships.map((doc) => {
        const friendId = doc.userA === anonId ? doc.userB : doc.userA;
        const online = chatManager ? chatManager.isUserOnline(friendId) : false;
        const inChat = chatManager ? chatManager.userActiveChat.has(friendId) : false;
        return {
          friendshipId: String(doc._id),
          label: makeFriendLabel(doc._id),
          online,
          inChat,
          friendsSince: doc.acceptedAt || doc.updatedAt || doc.createdAt,
        };
      });

      const pendingInvites = inviteManager
        ? inviteManager.getPendingForUser(anonId)
        : { incoming: [], outgoing: [] };

      return res.json({ friends, pendingInvites });
    } catch (err) {
      return next(err);
    }
  });

  // Unfriend a friend (verifies ownership strictly on server)
  router.post(
    '/:friendshipId/remove',
    ensureAnonIdentity,
    requireGateVerified,
    async (req, res, next) => {
      try {
        const { friendshipId } = req.params;
        if (!mongoose.isValidObjectId(friendshipId)) {
          return res.status(400).json({ error: 'Invalid friendship ID.' });
        }

        const doc = await Friendship.findById(friendshipId).lean();
        if (!doc || (doc.userA !== req.anonId && doc.userB !== req.anonId)) {
          return res.status(404).json({ error: 'Friendship not found.' });
        }

        const friendId = doc.userA === req.anonId ? doc.userB : doc.userA;
        await Friendship.deleteOne({ _id: doc._id });

        const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
        const inviteManager =
          typeof getFriendInviteManager === 'function' ? getFriendInviteManager() : null;

        if (chatManager && chatManager.getPartnerOfActiveChat(req.anonId) === friendId) {
          chatManager.endChat(req.anonId, 'ended');
        }
        inviteManager?.cancelAllForUser(req.anonId, 'removed');

        chatManager?.emitToUser(friendId, 'friend:list_updated', {});
        chatManager?.emitToUser(req.anonId, 'friend:list_updated', {});

        return res.json({ ok: true, removed: true });
      } catch (err) {
        return next(err);
      }
    }
  );

  // Block a friend directly from the Friends page (also removes friendship & ends chat if active)
  router.post(
    '/:friendshipId/block',
    ensureAnonIdentity,
    requireGateVerified,
    async (req, res, next) => {
      try {
        const { friendshipId } = req.params;
        if (!mongoose.isValidObjectId(friendshipId)) {
          return res.status(400).json({ error: 'Invalid friendship ID.' });
        }

        const doc = await Friendship.findById(friendshipId).lean();
        if (!doc || (doc.userA !== req.anonId && doc.userB !== req.anonId)) {
          return res.status(404).json({ error: 'Friendship not found.' });
        }

        const friendId = doc.userA === req.anonId ? doc.userB : doc.userA;

        await Block.updateOne(
          { blockerId: req.anonId, blockedId: friendId },
          { $setOnInsert: { blockerId: req.anonId, blockedId: friendId, createdAt: new Date() } },
          { upsert: true }
        );
        await Friendship.deleteOne({ _id: doc._id });

        const chatManager = typeof getChatManager === 'function' ? getChatManager() : null;
        const inviteManager =
          typeof getFriendInviteManager === 'function' ? getFriendInviteManager() : null;

        if (chatManager && chatManager.getPartnerOfActiveChat(req.anonId) === friendId) {
          chatManager.endChat(req.anonId, 'blocked');
        }
        inviteManager?.cancelAllForUser(req.anonId, 'blocked');

        chatManager?.emitToUser(friendId, 'friend:list_updated', {});
        chatManager?.emitToUser(req.anonId, 'friend:list_updated', {});

        return res.json({ ok: true, blocked: true });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
