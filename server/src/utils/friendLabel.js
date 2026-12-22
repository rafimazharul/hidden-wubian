/**
 * Generates a stable, friendly anonymous display label from a friendship ID
 * so raw anonymous cookie IDs are never exposed to other users.
 */
export function makeFriendLabel(friendshipId) {
  const str = String(friendshipId || '');
  const suffix = str.slice(-4).toUpperCase() || '0000';
  return `WUBian #${suffix}`;
}

/**
 * Returns the viewer's own custom nickname for this friendship if set,
 * otherwise falls back to the default anonymous WUBian label.
 */
export function getFriendLabelForUser(doc, viewerId) {
  if (!doc) return makeFriendLabel('');
  const isA = doc.userA === viewerId;
  const custom = isA ? doc.nicknameByA : doc.userB === viewerId ? doc.nicknameByB : '';
  if (typeof custom === 'string' && custom.trim()) {
    return custom.trim();
  }
  return makeFriendLabel(doc._id);
}

/**
 * Each user can rename a friend strictly ONE time per friendship.
 */
export function canUserRenameFriend(doc, viewerId) {
  if (!doc) return false;
  if (doc.userA === viewerId) return !doc.renamedByA;
  if (doc.userB === viewerId) return !doc.renamedByB;
  return false;
}

/**
 * Validates and cleans a custom friend nickname (1-30 chars, plain text).
 */
export function sanitizeFriendNickname(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Friend name must be text.' };
  }
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { ok: false, error: 'Please enter a name for your friend.' };
  }
  if (cleaned.length > 30) {
    return { ok: false, error: 'Friend name must be 30 characters or fewer.' };
  }
  return { ok: true, name: cleaned };
}
