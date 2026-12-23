import { AnonUser, DailyStats, PeriodStats } from '../models/index.js';
import { getDayKey, getIsoWeekKey, getMonthKey } from '../utils/dateKey.js';
import { getDatabaseState } from '../db/connect.js';

export async function recordChatStarted(chatType = 'random') {
  if (!getDatabaseState().connected) return;
  const now = new Date();
  const date = getDayKey(now);
  const weekKey = getIsoWeekKey(now);
  const monthKey = getMonthKey(now);
  const inc = {
    chatsStarted: 1,
    ...(chatType === 'friend' ? { friendChats: 1 } : { randomChats: 1 }),
  };

  try {
    await Promise.all([
      DailyStats.updateOne({ date }, { $inc: inc }, { upsert: true }),
      PeriodStats.updateOne(
        { periodKey: `week:${weekKey}` },
        { $setOnInsert: { periodType: 'week' }, $inc: { chatsStarted: 1 } },
        { upsert: true }
      ),
      PeriodStats.updateOne(
        { periodKey: `month:${monthKey}` },
        { $setOnInsert: { periodType: 'month' }, $inc: { chatsStarted: 1 } },
        { upsert: true }
      ),
    ]);
  } catch (err) {
    console.error(`[STATS] Failed to record chat start: ${err?.message}`);
  }
}

export async function recordPageVisit(anonId, { isNewVisit = false, existingUser = null } = {}) {
  if (!getDatabaseState().connected || !anonId) return;

  const now = new Date();
  const dayKey = getDayKey(now);
  const weekKey = getIsoWeekKey(now);
  const monthKey = getMonthKey(now);

  try {
    const user =
      existingUser ||
      (await AnonUser.findOne({ anonId })
        .select('firstVisitDate lastVisitDate lastVisitWeek lastVisitMonth')
        .lean());
    if (!user) return;

    const isFirstEver = !user.firstVisitDate || user.firstVisitDate === dayKey;
    const isNewDay = user.lastVisitDate !== dayKey;
    const isNewWeek = user.lastVisitWeek !== weekKey;
    const isNewMonth = user.lastVisitMonth !== monthKey;

    const updates = { lastSeenAt: now };
    if (!user.firstVisitDate) updates.firstVisitDate = dayKey;
    if (isNewDay) updates.lastVisitDate = dayKey;
    if (isNewWeek) updates.lastVisitWeek = weekKey;
    if (isNewMonth) updates.lastVisitMonth = monthKey;

    if (isNewDay || isNewWeek || isNewMonth || !user.firstVisitDate) {
      await AnonUser.updateOne({ anonId }, { $set: updates });
    }

    const dailyInc = {
      pageViews: 1,
      ...(isNewVisit || isNewDay ? { visits: 1 } : {}),
      ...(isNewDay ? { uniqueVisitors: 1 } : {}),
      ...(isNewDay && isFirstEver ? { newVisitors: 1 } : {}),
      ...(isNewDay && !isFirstEver ? { returningVisitors: 1 } : {}),
    };

    const ops = [DailyStats.updateOne({ date: dayKey }, { $inc: dailyInc }, { upsert: true })];

    const weekInc = {
      pageViews: 1,
      ...(isNewVisit || isNewDay ? { visits: 1 } : {}),
      ...(isNewWeek ? { uniqueVisitors: 1 } : {}),
      ...(isNewWeek && isFirstEver ? { newVisitors: 1 } : {}),
      ...(isNewWeek && !isFirstEver ? { returningVisitors: 1 } : {}),
    };
    ops.push(
      PeriodStats.updateOne(
        { periodKey: `week:${weekKey}` },
        { $setOnInsert: { periodType: 'week' }, $inc: weekInc },
        { upsert: true }
      )
    );

    const monthInc = {
      pageViews: 1,
      ...(isNewVisit || isNewDay ? { visits: 1 } : {}),
      ...(isNewMonth ? { uniqueVisitors: 1 } : {}),
      ...(isNewMonth && isFirstEver ? { newVisitors: 1 } : {}),
      ...(isNewMonth && !isFirstEver ? { returningVisitors: 1 } : {}),
    };
    ops.push(
      PeriodStats.updateOne(
        { periodKey: `month:${monthKey}` },
        { $setOnInsert: { periodType: 'month' }, $inc: monthInc },
        { upsert: true }
      )
    );

    await Promise.all(ops);
  } catch (err) {
    console.error(`[STATS] Failed to record visit: ${err?.message}`);
  }
}
