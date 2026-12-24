import { AnonUser, SiteConfig } from '../models/index.js';
import { getDatabaseState } from '../db/connect.js';
import { getCachedUserStatus, setCachedUserStatus } from '../services/cacheService.js';
import { DEFAULT_BLOCKED_WORDS } from './defaultWords.js';
import { ModerationFilter } from './filter.js';

const moderationFilter = new ModerationFilter(DEFAULT_BLOCKED_WORDS);

// Strike thresholds -> temporary restriction duration in minutes
export function getRestrictionMinutesForStrikes(strikes) {
  if (strikes < 3) return 0;
  if (strikes === 3) return 5;
  if (strikes === 4) return 10;
  return 30;
}

export async function loadModerationWordsFromDb() {
  if (!getDatabaseState().connected) return moderationFilter;
  const cfg = await SiteConfig.findById('global').select('blockedWords').lean();
  if (cfg?.blockedWords) {
    moderationFilter.updateWordLists(cfg.blockedWords);
  }
  return moderationFilter;
}

export function refreshModerationWords(wordLists) {
  moderationFilter.updateWordLists(wordLists);
}

export function getModerationFilter() {
  return moderationFilter;
}

export function checkMessageModeration(text) {
  return moderationFilter.check(text);
}

export async function getActiveRestriction(anonId) {
  if (!getDatabaseState().connected || !anonId) {
    return { restricted: false, restrictedUntil: null, remainingSeconds: 0 };
  }
  const user = await getCachedUserStatus(anonId);
  if (!user?.restrictedUntil) {
    return { restricted: false, restrictedUntil: null, remainingSeconds: 0 };
  }
  const diffMs = new Date(user.restrictedUntil).getTime() - Date.now();
  if (diffMs <= 0) {
    return { restricted: false, restrictedUntil: null, remainingSeconds: 0 };
  }
  return {
    restricted: true,
    restrictedUntil: user.restrictedUntil,
    remainingSeconds: Math.ceil(diffMs / 1000),
  };
}

export async function recordModerationViolation(anonId) {
  if (!getDatabaseState().connected || !anonId) {
    return {
      strikes: 1,
      restrictedUntil: null,
      warning:
        'Your message was not delivered because it violated our community rules. Repeated violations lead to temporary chat restrictions.',
    };
  }

  const updated = await AnonUser.findOneAndUpdate(
    { anonId },
    { $inc: { moderationStrikes: 1 }, $set: { lastSeenAt: new Date() } },
    { returnDocument: 'after' }
  ).lean();

  const strikes = updated?.moderationStrikes || 1;
  const restrictMinutes = getRestrictionMinutesForStrikes(strikes);
  let restrictedUntil = null;

  if (restrictMinutes > 0) {
    restrictedUntil = new Date(Date.now() + restrictMinutes * 60 * 1000);
    // Update in-memory cache immediately so enforcement & partner notification have zero extra DB wait
    setCachedUserStatus(anonId, { restrictedUntil });
    void AnonUser.updateOne({ anonId }, { $set: { restrictedUntil } }).catch((err) => {
      console.error(`[MODERATION] Failed to persist restrictedUntil: ${err?.message}`);
    });
  }

  const warning =
    restrictMinutes > 0
      ? `Your message was blocked. Because of repeated violations (strike ${strikes}), your chat access is temporarily restricted for ${restrictMinutes} minutes.`
      : `Your message was not delivered because it contains restricted language (warning ${strikes}/3). Continued violations will temporarily restrict your chat.`;

  return {
    strikes,
    restrictedUntil,
    restrictMinutes,
    warning,
  };
}
