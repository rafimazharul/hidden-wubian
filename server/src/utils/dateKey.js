// Campus timezone (Bangladesh Standard Time, UTC+6) for consistent daily/weekly/monthly totals
const CAMPUS_OFFSET_MS = 6 * 60 * 60 * 1000;

function toCampusDate(date = new Date()) {
  return new Date(date.getTime() + CAMPUS_OFFSET_MS);
}

export function getDayKey(date = new Date()) {
  const d = toCampusDate(date);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getMonthKey(date = new Date()) {
  const d = toCampusDate(date);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

export function getIsoWeekKey(date = new Date()) {
  const d = toCampusDate(date);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}
