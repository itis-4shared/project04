import type { DayData, KanjiDetail, WordItem } from '../types/study';

export type KanjiDictMap = Record<string, KanjiDetail>;

const KANJI_DETAIL_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/g;

let cachedKanjiDictPromise: Promise<KanjiDictMap> | null = null;

/**
 * Extracts unique CJK unified ideographs from `text` in first-appearance order
 * (excludes kana, iteration mark `々`, and `ヶ`).
 */
export function extractUniqueKanjiChars(text: string): string[] {
  if (!text) return [];
  const matches = text.match(KANJI_DETAIL_CHAR_RE) ?? [];
  return Array.from(new Set(matches));
}

/**
 * Loads the shared Kanji etymology/radical dictionary once and caches it in memory.
 */
export function loadKanjiDict(): Promise<KanjiDictMap> {
  if (!cachedKanjiDictPromise) {
    const base = import.meta.env.BASE_URL;
    cachedKanjiDictPromise = fetch(`${base}data/kanji-dict.json`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to load kanji-dict.json (HTTP ${res.status})`);
        }
        const parsed = (await res.json()) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as KanjiDictMap;
        }
        return {};
      })
      .catch((err) => {
        console.warn('[kanjiDict] load failed:', err);
        cachedKanjiDictPromise = null;
        return {};
      });
  }
  return cachedKanjiDictPromise;
}

/**
 * Resolves `KanjiDetail[]` for a word by preferring inline `word.kanji_details`
 * and falling back to the shared `kanji-dict.json` dictionary.
 */
export function resolveWordKanjiDetails(
  word: WordItem,
  dict: KanjiDictMap
): KanjiDetail[] {
  const chars = extractUniqueKanjiChars(word.kanji);
  if (chars.length === 0) return [];

  const inlineMap = new Map<string, KanjiDetail>();
  if (Array.isArray(word.kanji_details)) {
    for (const detail of word.kanji_details) {
      if (detail && detail.char) {
        inlineMap.set(detail.char, detail);
      }
    }
  }

  const resolved: KanjiDetail[] = [];
  for (const ch of chars) {
    const found = inlineMap.get(ch) ?? dict[ch];
    if (found) {
      resolved.push(found);
    }
  }
  return resolved;
}

/**
 * Returns a DayData copy where every Kanji word has its `kanji_details` populated
 * from inline data or the shared dictionary.
 */
export function attachKanjiDetailsToDay(day: DayData, dict: KanjiDictMap): DayData {
  return {
    ...day,
    words: day.words.map((word) => ({
      ...word,
      kanji_details: resolveWordKanjiDetails(word, dict),
    })),
  };
}
