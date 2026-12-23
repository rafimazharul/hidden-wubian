import { AnonUser, Block, SiteConfig } from '../models/index.js';
import { getDatabaseState } from '../db/connect.js';

const SITE_CONFIG_TTL_MS = 60 * 1000; // 60s cache for global site config
const USER_STATUS_TTL_MS = 30 * 1000; // 30s cache for ban/restriction/gate flags
const BLOCK_PAIR_TTL_MS = 30 * 1000; // 30s cache for block checks during queue matching
const MAX_CACHE_ENTRIES = 5000;

let siteConfigCache = {
  value: null,
  expiresAt: 0,
};

// anonId -> { value, expiresAt }
const userStatusCache = new Map();

// "idA:idB" (sorted) -> { blocked: boolean, expiresAt: number }
const blockPairCache = new Map();

function setBounded(map, key, entry, maxEntries = MAX_CACHE_ENTRIES) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, entry);
}

function makeSortedPairKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export async function getCachedSiteConfig() {
  const now = Date.now();
  if (siteConfigCache.value && siteConfigCache.expiresAt > now) {
    return siteConfigCache.value;
  }

  if (!getDatabaseState().connected) {
    return siteConfigCache.value || null;
  }

  const doc = await SiteConfig.findById('global')
    .select(
      'campusQuestion campusQuestions.prompt campusQuestions.options maintenanceMode maintenanceMessage announcement voiceEnabled'
    )
    .lean();

  if (doc) {
    siteConfigCache = {
      value: doc,
      expiresAt: now + SITE_CONFIG_TTL_MS,
    };
  }
  return doc || null;
}

export function invalidateSiteConfigCache() {
  siteConfigCache = { value: null, expiresAt: 0 };
}

export async function getCachedUserStatus(anonId) {
  if (!anonId) return null;
  const now = Date.now();
  const cached = userStatusCache.get(anonId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  if (cached) userStatusCache.delete(anonId);

  if (!getDatabaseState().connected) return null;

  const doc = await AnonUser.findOne({ anonId })
    .select('gateVerified ageConfirmed banned banReason restrictedUntil')
    .lean();

  const normalized = doc
    ? {
        gateVerified: Boolean(doc.gateVerified),
        ageConfirmed: Boolean(doc.ageConfirmed),
        banned: Boolean(doc.banned),
        banReason: doc.banReason || '',
        restrictedUntil: doc.restrictedUntil || null,
      }
    : null;

  if (normalized) {
    setBounded(userStatusCache, anonId, {
      value: normalized,
      expiresAt: now + USER_STATUS_TTL_MS,
    });
  }
  return normalized;
}

export function setCachedUserStatus(anonId, status) {
  if (!anonId || !status) return;
  const prev = userStatusCache.get(anonId)?.value || {};
  setBounded(userStatusCache, anonId, {
    value: {
      gateVerified:
        status.gateVerified !== undefined ? Boolean(status.gateVerified) : Boolean(prev.gateVerified),
      ageConfirmed:
        status.ageConfirmed !== undefined ? Boolean(status.ageConfirmed) : Boolean(prev.ageConfirmed),
      banned: status.banned !== undefined ? Boolean(status.banned) : Boolean(prev.banned),
      banReason: status.banReason !== undefined ? String(status.banReason || '') : prev.banReason || '',
      restrictedUntil:
        status.restrictedUntil !== undefined ? status.restrictedUntil : prev.restrictedUntil || null,
    },
    expiresAt: Date.now() + USER_STATUS_TTL_MS,
  });
}

export function invalidateUserStatusCache(anonId) {
  if (anonId) userStatusCache.delete(anonId);
}

export async function getCachedAreBlocked(userA, userB) {
  if (!userA || !userB) return false;
  const pairKey = makeSortedPairKey(userA, userB);
  const now = Date.now();
  const cached = blockPairCache.get(pairKey);
  if (cached && cached.expiresAt > now) {
    return cached.blocked;
  }
  if (cached) blockPairCache.delete(pairKey);

  if (!getDatabaseState().connected) return false;

  const exists = await Block.exists({
    $or: [
      { blockerId: userA, blockedId: userB },
      { blockerId: userB, blockedId: userA },
    ],
  });
  const blocked = Boolean(exists);
  setBounded(blockPairCache, pairKey, {
    blocked,
    expiresAt: now + BLOCK_PAIR_TTL_MS,
  });
  return blocked;
}

export function invalidateBlockCachePair(userA, userB) {
  if (!userA || !userB) return;
  blockPairCache.delete(makeSortedPairKey(userA, userB));
}

export function pruneExpiredCaches(now = Date.now()) {
  if (siteConfigCache.expiresAt && siteConfigCache.expiresAt <= now) {
    siteConfigCache = { value: null, expiresAt: 0 };
  }
  for (const [key, entry] of userStatusCache.entries()) {
    if (entry.expiresAt <= now) userStatusCache.delete(key);
  }
  for (const [key, entry] of blockPairCache.entries()) {
    if (entry.expiresAt <= now) blockPairCache.delete(key);
  }
}

export function clearAllCaches() {
  siteConfigCache = { value: null, expiresAt: 0 };
  userStatusCache.clear();
  blockPairCache.clear();
}
