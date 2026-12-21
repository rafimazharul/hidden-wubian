/**
 * Generates a stable, friendly anonymous display label from a friendship ID
 * so raw anonymous cookie IDs are never exposed to other users.
 */
export function makeFriendLabel(friendshipId) {
  const str = String(friendshipId || '');
  const suffix = str.slice(-4).toUpperCase() || '0000';
  return `WUBian #${suffix}`;
}
