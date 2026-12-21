import bcrypt from 'bcryptjs';
import { AnonUser } from './AnonUser.js';
import { SiteConfig } from './SiteConfig.js';
import { Block } from './Block.js';
import { Friendship } from './Friendship.js';
import { Report, REPORT_REASONS } from './Report.js';
import { ReportEvidence, EVIDENCE_RETENTION_DAYS } from './ReportEvidence.js';
import { DailyStats } from './DailyStats.js';
import { PeriodStats } from './PeriodStats.js';
import { AdminAuditLog } from './AdminAuditLog.js';
import { DEFAULT_BLOCKED_WORDS, hasAnyBlockedWords } from '../moderation/defaultWords.js';

export function normalizeCampusAnswer(answer) {
  return String(answer || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export async function hashCampusAnswer(answer) {
  const normalized = normalizeCampusAnswer(answer);
  return bcrypt.hash(normalized, 10);
}

export async function verifyCampusAnswer(answer, hash) {
  if (!answer || !hash) return false;
  const normalized = normalizeCampusAnswer(answer);
  return bcrypt.compare(normalized, hash);
}

export async function ensureSiteConfig({ campusQuestion, campusAnswer }) {
  const existing = await SiteConfig.findById('global').lean();
  if (existing) {
    if (!existing.blockedWordsSeeded && !hasAnyBlockedWords(existing.blockedWords)) {
      return SiteConfig.findOneAndUpdate(
        { _id: 'global' },
        {
          $set: {
            blockedWords: DEFAULT_BLOCKED_WORDS,
            blockedWordsSeeded: true,
          },
        },
        { returnDocument: 'after' }
      ).lean();
    }
    return existing;
  }

  const answerHash = await hashCampusAnswer(campusAnswer || 'wub');
  const created = await SiteConfig.findOneAndUpdate(
    { _id: 'global' },
    {
      $setOnInsert: {
        _id: 'global',
        campusQuestion: campusQuestion || 'What is the short name of our university?',
        campusAnswerHash: answerHash,
        maintenanceMode: false,
        announcement: '',
        blockedWords: DEFAULT_BLOCKED_WORDS,
        blockedWordsSeeded: true,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  ).lean();

  return created;
}

export {
  AnonUser,
  SiteConfig,
  Block,
  Friendship,
  Report,
  REPORT_REASONS,
  ReportEvidence,
  EVIDENCE_RETENTION_DAYS,
  DailyStats,
  PeriodStats,
  AdminAuditLog,
};
