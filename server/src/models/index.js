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
import { Feedback, FEEDBACK_CATEGORIES, FEEDBACK_STATUSES } from './Feedback.js';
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

export const DEFAULT_CAMPUS_QUESTIONS = [
  {
    prompt: 'Which floor is our varsity cafeteria on?',
    options: ['Ground Floor', '2nd Floor', '4th Floor', 'Rooftop'],
    answer: 'Ground Floor',
  },
  {
    prompt: 'How many lifts are in our varsity?',
    options: ['1', '2', '3', '4'],
    answer: '2',
  },
];

export async function buildDefaultCampusQuestions() {
  return Promise.all(
    DEFAULT_CAMPUS_QUESTIONS.map(async (q) => ({
      prompt: q.prompt,
      options: [...q.options],
      answerHash: await hashCampusAnswer(q.answer),
    }))
  );
}

export async function ensureSiteConfig({ campusQuestion, campusAnswer }) {
  const existing = await SiteConfig.findById('global').lean();
  if (existing) {
    const patch = {};
    if (!existing.blockedWordsSeeded && !hasAnyBlockedWords(existing.blockedWords)) {
      patch.blockedWords = DEFAULT_BLOCKED_WORDS;
      patch.blockedWordsSeeded = true;
    }
    if (!Array.isArray(existing.campusQuestions) || existing.campusQuestions.length === 0) {
      patch.campusQuestions = await buildDefaultCampusQuestions();
    } else if (
      existing.campusQuestions.length > 1 &&
      existing.campusQuestions.some((q) => /which day is our varsity off/i.test(String(q?.prompt || '')))
    ) {
      patch.campusQuestions = existing.campusQuestions.filter(
        (q) => !/which day is our varsity off/i.test(String(q?.prompt || ''))
      );
    }
    if (Object.keys(patch).length > 0) {
      return SiteConfig.findOneAndUpdate(
        { _id: 'global' },
        { $set: patch },
        { returnDocument: 'after' }
      ).lean();
    }
    return existing;
  }

  const [answerHash, defaultQuestions] = await Promise.all([
    hashCampusAnswer(campusAnswer || 'wub'),
    buildDefaultCampusQuestions(),
  ]);
  const created = await SiteConfig.findOneAndUpdate(
    { _id: 'global' },
    {
      $setOnInsert: {
        _id: 'global',
        campusQuestion: campusQuestion || defaultQuestions[0].prompt,
        campusAnswerHash: answerHash,
        campusQuestions: defaultQuestions,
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
  Feedback,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
};
