/**
 * Default starter moderation word lists for Hidden WUBian.
 * Admin can view and edit these lists at any time from /archive/dashboard.
 * Kept intentionally focused on clear offensive/abusive terms to avoid false positives.
 */
export const DEFAULT_BLOCKED_WORDS = {
  en: [
    'fuck',
    'fucker',
    'fucking',
    'fucked',
    'motherfucker',
    'shit',
    'bullshit',
    'bitch',
    'bitches',
    'asshole',
    'bastard',
    'dick',
    'dickhead',
    'pussy',
    'slut',
    'whore',
    'cunt',
    'rape',
    'rapist',
    'porn',
    'nude',
    'nudes',
    'kill yourself',
    'kys',
  ],
  bn: [
    'খানকি',
    'খানকির',
    'মাগী',
    'মাগি',
    'মাগীর',
    'বেশ্যা',
    'চোদা',
    'চোদনা',
    'চুদ',
    'চুদি',
    'চুদব',
    'মাদারচোদ',
    'বাইনচোদ',
    'বোকাচোদা',
    'কুত্তার বাচ্চা',
    'হারামজাদা',
    'হারামি',
    'বাল',
    'বালের',
    'গুদ',
    'ধন',
    'রান্ডি',
    'শালা',
  ],
  banglish: [
    'madarchod',
    'madarchoda',
    'bainchod',
    'behenchod',
    'bokachoda',
    'khanki',
    'khankir',
    'magi',
    'magir',
    'beshya',
    'choda',
    'chodna',
    'chud',
    'chudi',
    'chudbo',
    'haramjada',
    'harami',
    'kuttar baccha',
    'kuttar bachcha',
    'randi',
    'bal',
    'baler',
    'bara',
    'gud',
    'chodu',
  ],
};

export function hasAnyBlockedWords(blockedWords) {
  if (!blockedWords) return false;
  return (
    (Array.isArray(blockedWords.en) && blockedWords.en.length > 0) ||
    (Array.isArray(blockedWords.bn) && blockedWords.bn.length > 0) ||
    (Array.isArray(blockedWords.banglish) && blockedWords.banglish.length > 0)
  );
}
