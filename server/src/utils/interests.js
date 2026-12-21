export const MAX_INTERESTS = 3;
export const MAX_INTEREST_LENGTH = 24;

// Allow letters (including Bangla), numbers, spaces, and hyphens
const VALID_INTEREST_CHAR_RE = /[^a-z0-9\u0980-\u09FF\s-]/giu;

export function sanitizeInterests(rawList) {
  if (!Array.isArray(rawList)) return [];

  const result = [];
  const seen = new Set();

  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const cleaned = item
      .normalize('NFKC')
      .replace(VALID_INTEREST_CHAR_RE, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .slice(0, MAX_INTEREST_LENGTH);

    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= MAX_INTERESTS) break;
  }

  return result;
}

export function findSharedInterests(listA = [], listB = []) {
  if (!listA.length || !listB.length) return [];
  const setB = new Set(listB);
  return listA.filter((tag) => setB.has(tag));
}
