import { DEFAULT_BLOCKED_WORDS } from './defaultWords.js';

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF\u00AD]/g;
const LEET_MAP = {
  '@': 'a',
  '4': 'a',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '0': 'o',
  '$': 's',
  '5': 's',
  '7': 't',
};

// Bangla Unicode block (U+0980 to U+09FF)
const HAS_BANGLA_RE = /[\u0980-\u09FF]/;
const TOKEN_SPLIT_RE = /[^a-z0-9\u0980-\u09FF]+/u;
const INTERNAL_OBFUSCATION_RE = /[._\-*+~`'|/\\,:;!?@#$%^&()[\]{}]+/g;

function normalizeBase(str) {
  return String(str || '')
    .normalize('NFKC')
    .replace(ZERO_WIDTH_RE, '')
    .toLowerCase();
}

function applyLeet(token) {
  // Only apply Latin leetspeak mapping to non-Bangla tokens that contain at least one Latin letter.
  // Keep trailing/leading "!" as punctuation; only map internal "!" (e.g. bullsh!t, b!tch).
  if (HAS_BANGLA_RE.test(token) || !/[a-z]/.test(token)) {
    return token;
  }
  const internalBangMapped = token.replace(/(?<=[a-z0-9@4310$57])!(?=[a-z0-9@4310$57])/g, 'i');
  return internalBangMapped.replace(/[@4310$57]/g, (ch) => LEET_MAP[ch] || ch);
}

function collapseRepeats(str) {
  // Collapse consecutive identical code points (e.g. fuuuuck -> fuck, মাগীীী -> মাগী)
  return str.replace(/(.)\1+/gu, '$1');
}

function normalizeWordEntry(raw) {
  const base = normalizeBase(raw).trim();
  if (!base) return null;
  const parts = base
    .split(/\s+/)
    .map((part) => collapseRepeats(applyLeet(part.replace(INTERNAL_OBFUSCATION_RE, ''))))
    .filter(Boolean);
  if (parts.length === 0) return null;
  return {
    raw: base,
    parts,
    joined: parts.join(''),
    isPhrase: parts.length > 1,
  };
}

export class ModerationFilter {
  constructor(wordLists = DEFAULT_BLOCKED_WORDS) {
    this.singleWords = new Set();
    this.phrases = []; // Array<string[]>
    this.wordLists = { en: [], bn: [], banglish: [] };
    this.updateWordLists(wordLists);
  }

  updateWordLists(wordLists = DEFAULT_BLOCKED_WORDS) {
    const en = Array.isArray(wordLists?.en) ? wordLists.en : [];
    const bn = Array.isArray(wordLists?.bn) ? wordLists.bn : [];
    const banglish = Array.isArray(wordLists?.banglish) ? wordLists.banglish : [];

    this.wordLists = {
      en: [...en],
      bn: [...bn],
      banglish: [...banglish],
    };

    const nextSingle = new Set();
    const nextPhrases = [];

    for (const raw of [...en, ...bn, ...banglish]) {
      const entry = normalizeWordEntry(raw);
      if (!entry) continue;
      if (entry.isPhrase) {
        nextPhrases.push(entry.parts);
      } else {
        nextSingle.add(entry.parts[0]);
      }
    }

    this.singleWords = nextSingle;
    this.phrases = nextPhrases;
  }

  /**
   * Checks whether a message contains any blocked word/phrase in EN, BN, or Banglish.
   * Uses word/token boundaries and spaced-letter collapse to catch evasion
   * (case, repeats, spacing, symbols, leetspeak) without false-matching inside innocent words.
   */
  check(rawText) {
    const base = normalizeBase(rawText);
    if (!base.trim()) {
      return { blocked: false, match: null };
    }

    const whitespaceChunks = base.split(/\s+/).filter(Boolean);

    // 1. Check obfuscated single-chunk tokens (e.g. f.u.c.k, f*u*c*k, m@darch0d, খা.ন.কি)
    const normalizedChunks = [];
    for (const chunk of whitespaceChunks) {
      // Strip leading/trailing punctuation first, then map leetspeak before stripping symbols
      const trimmedEdge = chunk.replace(/^[^a-z0-9\u0980-\u09FF@431!0$57]+|[^a-z0-9\u0980-\u09FF@431!0$57]+$/giu, '');
      const leetApplied = applyLeet(trimmedEdge);
      const deobfuscated = collapseRepeats(leetApplied.replace(INTERNAL_OBFUSCATION_RE, ''));
      if (deobfuscated) {
        normalizedChunks.push(deobfuscated);
        if (this.singleWords.has(deobfuscated)) {
          return { blocked: true, match: deobfuscated };
        }
      }

      // Also check star-censored single missing letter like f*ck -> check if chunk had * and matches
      if (trimmedEdge.includes('*') && !HAS_BANGLA_RE.test(trimmedEdge)) {
        const starPattern = trimmedEdge.replace(/[^a-z*]/g, '');
        if (starPattern.length >= 4 && starPattern.length <= 16) {
          const regex = new RegExp(`^${starPattern.replace(/\*/g, '[a-z]')}$`);
          for (const word of this.singleWords) {
            if (word.length === starPattern.length && regex.test(word)) {
              return { blocked: true, match: word };
            }
          }
        }
      }
    }

    // 2. Standard word-boundary tokenization (handles punctuation-adjacent words like "hello,fuck!")
    const tokens = [];
    for (const chunk of whitespaceChunks) {
      const leetChunk = applyLeet(chunk);
      const subTokens = leetChunk
        .split(TOKEN_SPLIT_RE)
        .map((t) => collapseRepeats(t))
        .filter(Boolean);
      for (const tok of subTokens) {
        tokens.push(tok);
        if (this.singleWords.has(tok)) {
          return { blocked: true, match: tok };
        }
      }
    }

    // 3. Spaced-out letter collapse (e.g. "f u c k", "m a d a r c h o d", "খ া ন ক ি", "ব া ল")
    // Joins ONLY runs of consecutive 1-codepoint tokens so normal words never falsely glue together.
    let i = 0;
    while (i < normalizedChunks.length) {
      if ([...normalizedChunks[i]].length === 1) {
        let j = i;
        while (j < normalizedChunks.length && [...normalizedChunks[j]].length === 1) {
          j += 1;
        }
        if (j - i >= 2) {
          const glued = collapseRepeats(normalizedChunks.slice(i, j).join(''));
          if (this.singleWords.has(glued)) {
            return { blocked: true, match: glued };
          }
        }
        i = j;
      } else {
        i += 1;
      }
    }

    // 4. Multi-word phrase check on exact token sequence boundaries
    for (const phraseParts of this.phrases) {
      const len = phraseParts.length;
      if (tokens.length < len) continue;
      for (let start = 0; start <= tokens.length - len; start += 1) {
        let allMatch = true;
        for (let k = 0; k < len; k += 1) {
          if (tokens[start + k] !== phraseParts[k]) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          return { blocked: true, match: phraseParts.join(' ') };
        }
      }
    }

    return { blocked: false, match: null };
  }
}
