import {
  QUIZ_TYPES,
  type AccuracyLogMap,
  type QuizResultItem,
  type QuizResultRecord,
  type SrsRating,
  type SrsStateMap,
  type TypeAccuracyMap,
  type UserSettings,
  type WeeklyQuizResultRecord,
  type WordItem,
} from '../types/study';
import { createSrsCard, getLocalToday, reviewSrsCard } from './srs';

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryFallback = new Map<string, string>();

const LocalStorageAdapter: StorageAdapter = {
  getItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  },
  setItem(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      memoryFallback.set(key, value);
    }
  },
  removeItem(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      memoryFallback.delete(key);
    }
  },
};

let activeAdapter: StorageAdapter = LocalStorageAdapter;

/**
 * Allows swapping the underlying storage engine (e.g., Capacitor Preferences)
 * without changing any UI or domain code.
 */
export function setStorageAdapter(adapter: StorageAdapter): void {
  activeAdapter = adapter;
}

export const ACCURACY_LOG_KEY = 'jlpt_n3_accuracy_log';
export const QUIZ_HISTORY_KEY = 'jlpt_n3_quiz_history';
export const WEEKLY_HISTORY_KEY = 'jlpt_n3_weekly_history';
export const TYPE_ACCURACY_KEY = 'jlpt_n3_type_accuracy_log';
export const CHECKED_WORDS_KEY = 'jlpt_n3_checked_words';
export const SETTINGS_KEY = 'jlpt_n3_settings';
export const SRS_STATE_KEY = 'jlpt_n3_srs_state';

export function getDefaultAccuracyLog(): AccuracyLogMap {
  return {};
}

export function createEmptyTypeAccuracy(): TypeAccuracyMap {
  return {
    kanji_reading: { attempts: 0, correct: 0, wrong: 0, lastDate: null },
    kanji_writing: { attempts: 0, correct: 0, wrong: 0, lastDate: null },
    context_usage: { attempts: 0, correct: 0, wrong: 0, lastDate: null },
    synonym: { attempts: 0, correct: 0, wrong: 0, lastDate: null },
    grammar_usage: { attempts: 0, correct: 0, wrong: 0, lastDate: null },
  };
}

export function getTodayDateString(): string {
  return getLocalToday();
}

export function loadAccuracyLog(): AccuracyLogMap {
  const raw = activeAdapter.getItem(ACCURACY_LOG_KEY);
  if (raw === null) {
    return getDefaultAccuracyLog();
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as AccuracyLogMap;
    }
  } catch {
    // Fall through to empty reset on corrupted JSON
  }
  return getDefaultAccuracyLog();
}

export function saveAccuracyLog(log: AccuracyLogMap): void {
  activeAdapter.setItem(ACCURACY_LOG_KEY, JSON.stringify(log));
}

export function recordQuizToAccuracyLog(
  dayOrLabel: number | string,
  items: QuizResultItem[],
  allDayWords?: WordItem[]
): AccuracyLogMap {
  const log = loadAccuracyLog();
  const today = getTodayDateString();
  const label =
    typeof dayOrLabel === 'number' ? `Day ${dayOrLabel} 복습 퀴즈` : dayOrLabel;
  const studyLabel =
    typeof dayOrLabel === 'number' ? `Day ${dayOrLabel} 학습` : dayOrLabel;
  const dedupeToken =
    typeof dayOrLabel === 'number' ? `Day ${dayOrLabel}` : dayOrLabel;

  // Register every word from the Day (including non-quizzed words with attempts: 0)
  if (Array.isArray(allDayWords) && allDayWords.length > 0) {
    for (const w of allDayWords) {
      const key = w.kanji;
      if (!log[key]) {
        log[key] = {
          word: w.kanji,
          reading: w.reading,
          meaning: w.meaning_ko,
          attempts: 0,
          correct: 0,
          wrong: 0,
          lastDate: today,
          note: studyLabel,
        };
      } else {
        const existingNote = log[key].note ?? '';
        if (!existingNote.includes(dedupeToken)) {
          log[key].note = existingNote ? `${existingNote} · ${studyLabel}` : studyLabel;
        }
        log[key].lastDate = today;
      }
    }
  }

  for (const item of items) {
    const key = item.targetWord;
    if (!log[key]) {
      log[key] = {
        word: item.targetWord,
        reading: item.targetReading,
        meaning: item.targetMeaning,
        attempts: 0,
        correct: 0,
        wrong: 0,
        lastDate: today,
        note: label,
      };
    } else {
      const existingNote = log[key].note ?? '';
      if (!existingNote.includes(dedupeToken)) {
        log[key].note = existingNote ? `${existingNote} · ${label}` : label;
      }
    }

    log[key].attempts += 1;
    if (item.isCorrect) {
      log[key].correct += 1;
    } else {
      log[key].wrong += 1;
    }
    log[key].lastDate = today;
  }

  saveAccuracyLog(log);
  return log;
}

export function loadTypeAccuracy(): TypeAccuracyMap {
  const empty = createEmptyTypeAccuracy();
  const raw = activeAdapter.getItem(TYPE_ACCURACY_KEY);
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<TypeAccuracyMap>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const type of QUIZ_TYPES) {
        const entry = parsed[type];
        if (entry && typeof entry === 'object') {
          empty[type] = {
            attempts: Number(entry.attempts) || 0,
            correct: Number(entry.correct) || 0,
            wrong: Number(entry.wrong) || 0,
            lastDate: typeof entry.lastDate === 'string' ? entry.lastDate : null,
          };
        }
      }
      return empty;
    }
  } catch {
    // fallback to empty
  }
  return empty;
}

export function saveTypeAccuracy(map: TypeAccuracyMap): void {
  activeAdapter.setItem(TYPE_ACCURACY_KEY, JSON.stringify(map));
}

export function recordQuizToTypeAccuracy(items: QuizResultItem[]): TypeAccuracyMap {
  const map = loadTypeAccuracy();
  const today = getTodayDateString();

  for (const item of items) {
    const bucket = map[item.type];
    if (!bucket) continue;
    bucket.attempts += 1;
    if (item.isCorrect) bucket.correct += 1;
    else bucket.wrong += 1;
    bucket.lastDate = today;
  }

  saveTypeAccuracy(map);
  return map;
}

export function loadQuizHistory(): QuizResultRecord[] {
  const raw = activeAdapter.getItem(QUIZ_HISTORY_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QuizResultRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveQuizResult(record: QuizResultRecord): QuizResultRecord[] {
  const history = loadQuizHistory();
  const next = [record, ...history].slice(0, 50);
  activeAdapter.setItem(QUIZ_HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function loadWeeklyHistory(): WeeklyQuizResultRecord[] {
  const raw = activeAdapter.getItem(WEEKLY_HISTORY_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as WeeklyQuizResultRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveWeeklyResult(
  record: WeeklyQuizResultRecord
): WeeklyQuizResultRecord[] {
  const history = loadWeeklyHistory();
  const next = [record, ...history].slice(0, 50);
  activeAdapter.setItem(WEEKLY_HISTORY_KEY, JSON.stringify(next));
  return next;
}

function loadCheckedWordsMap(): Record<string, string[]> {
  const raw = activeAdapter.getItem(CHECKED_WORDS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string[]>;
    }
  } catch {
    // ignore invalid cache
  }
  return {};
}

export function loadCheckedWords(day: number): string[] {
  const map = loadCheckedWordsMap();
  const key = `day-${day}`;
  return Array.isArray(map[key]) ? map[key] : [];
}

export function toggleCheckedWord(day: number, wordId: string): string[] {
  const map = loadCheckedWordsMap();
  const key = `day-${day}`;
  const current = new Set(Array.isArray(map[key]) ? map[key] : []);
  if (current.has(wordId)) {
    current.delete(wordId);
  } else {
    current.add(wordId);
  }
  const updated = Array.from(current);
  map[key] = updated;
  activeAdapter.setItem(CHECKED_WORDS_KEY, JSON.stringify(map));
  return updated;
}

export function loadSettings(): UserSettings {
  const raw = activeAdapter.getItem(SETTINGS_KEY);
  if (!raw) return { showFurigana: true };
  try {
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      showFurigana: typeof parsed.showFurigana === 'boolean' ? parsed.showFurigana : true,
    };
  } catch {
    return { showFurigana: true };
  }
}

export function saveSettings(settings: UserSettings): void {
  activeAdapter.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function buildInitialSrsFromAccuracy(log: AccuracyLogMap): SrsStateMap {
  const today = getTodayDateString();
  const seeded: SrsStateMap = {};
  for (const entry of Object.values(log)) {
    if (entry.wrong > 0) {
      seeded[entry.word] = {
        ...createSrsCard({
          word: entry.word,
          reading: entry.reading,
          meaning: entry.meaning,
          today,
        }),
        lapses: entry.wrong,
      };
    }
  }
  return seeded;
}

export function resetStorageAdapterToDefault(): void {
  activeAdapter = LocalStorageAdapter;
}

export function loadSrsState(): SrsStateMap {
  const raw = activeAdapter.getItem(SRS_STATE_KEY);
  if (raw === null) {
    return buildInitialSrsFromAccuracy(loadAccuracyLog());
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as SrsStateMap;
    }
  } catch {
    // fall back to accuracy-derived map
  }
  return buildInitialSrsFromAccuracy(loadAccuracyLog());
}

export function saveSrsState(map: SrsStateMap): void {
  activeAdapter.setItem(SRS_STATE_KEY, JSON.stringify(map));
}

export function enqueueWrongWordsToSrs(
  items: QuizResultItem[],
  dayWords: WordItem[]
): SrsStateMap {
  const state = loadSrsState();
  const today = getTodayDateString();
  const wordLookup = new Map(dayWords.map((w) => [w.kanji, w]));

  for (const item of items) {
    const matched = wordLookup.get(item.targetWord);
    const existing = state[item.targetWord];

    if (!item.isCorrect) {
      state[item.targetWord] = {
        ...(existing ??
          createSrsCard({
            word: item.targetWord,
            reading: item.targetReading,
            meaning: item.targetMeaning,
            today,
          })),
        ruby: matched?.ruby ?? existing?.ruby,
        shinjitaiNote: matched?.shinjitai_note ?? existing?.shinjitaiNote,
        exampleJpRuby: matched?.example.jp_ruby ?? existing?.exampleJpRuby,
        exampleKo: matched?.example.ko ?? existing?.exampleKo,
        intervalDays: 0,
        repetitions: 0,
        lapses: (existing?.lapses ?? 0) + 1,
        dueDate: today,
      };
    } else if (existing && matched && !existing.ruby) {
      state[item.targetWord] = {
        ...existing,
        ruby: matched.ruby,
        shinjitaiNote: matched.shinjitai_note,
        exampleJpRuby: matched.example.jp_ruby,
        exampleKo: matched.example.ko,
      };
    }
  }

  saveSrsState(state);
  return state;
}

export function upsertWordToSrs(word: WordItem): SrsStateMap {
  const state = loadSrsState();
  const today = getTodayDateString();
  const existing = state[word.kanji];
  if (existing) {
    state[word.kanji] = {
      ...existing,
      ruby: word.ruby,
      shinjitaiNote: word.shinjitai_note,
      exampleJpRuby: word.example.jp_ruby,
      exampleKo: word.example.ko,
      dueDate: today,
    };
  } else {
    state[word.kanji] = createSrsCard({
      word: word.kanji,
      ruby: word.ruby,
      reading: word.reading,
      meaning: word.meaning_ko,
      shinjitaiNote: word.shinjitai_note,
      exampleJpRuby: word.example.jp_ruby,
      exampleKo: word.example.ko,
      today,
    });
  }
  saveSrsState(state);
  return state;
}

export function applySrsReview(word: string, rating: SrsRating): SrsStateMap {
  const state = loadSrsState();
  const card = state[word];
  if (!card) return state;
  state[word] = reviewSrsCard(card, rating, getTodayDateString());
  saveSrsState(state);
  return state;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  accuracyLog: AccuracyLogMap;
  quizHistory: QuizResultRecord[];
  checkedWords: Record<string, string[]>;
  settings: UserSettings;
  srsState?: SrsStateMap;
  typeAccuracy?: TypeAccuracyMap;
  weeklyHistory?: WeeklyQuizResultRecord[];
}

export interface ImportSummary {
  accuracyCount: number;
  srsCount: number;
  historyCount: number;
}

export function exportAllDataJson(): string {
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    accuracyLog: loadAccuracyLog(),
    quizHistory: loadQuizHistory(),
    checkedWords: loadCheckedWordsMap(),
    settings: loadSettings(),
    srsState: loadSrsState(),
    typeAccuracy: loadTypeAccuracy(),
    weeklyHistory: loadWeeklyHistory(),
  };
  return JSON.stringify(payload, null, 2);
}

export function importAllDataJson(json: string): ImportSummary {
  const parsed = JSON.parse(json) as Partial<BackupPayload>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('올바르지 않은 백업 파일 형식입니다.');
  }

  let hasRecognizedSection = false;

  if (parsed.accuracyLog && typeof parsed.accuracyLog === 'object' && !Array.isArray(parsed.accuracyLog)) {
    saveAccuracyLog(parsed.accuracyLog);
    hasRecognizedSection = true;
  }
  if (Array.isArray(parsed.quizHistory)) {
    activeAdapter.setItem(QUIZ_HISTORY_KEY, JSON.stringify(parsed.quizHistory));
    hasRecognizedSection = true;
  }
  if (parsed.checkedWords && typeof parsed.checkedWords === 'object' && !Array.isArray(parsed.checkedWords)) {
    activeAdapter.setItem(CHECKED_WORDS_KEY, JSON.stringify(parsed.checkedWords));
    hasRecognizedSection = true;
  }
  if (parsed.settings && typeof parsed.settings === 'object') {
    saveSettings({
      showFurigana:
        typeof parsed.settings.showFurigana === 'boolean'
          ? parsed.settings.showFurigana
          : true,
    });
    hasRecognizedSection = true;
  }
  if (parsed.srsState && typeof parsed.srsState === 'object' && !Array.isArray(parsed.srsState)) {
    saveSrsState(parsed.srsState);
    hasRecognizedSection = true;
  }
  if (parsed.typeAccuracy && typeof parsed.typeAccuracy === 'object' && !Array.isArray(parsed.typeAccuracy)) {
    saveTypeAccuracy({
      ...createEmptyTypeAccuracy(),
      ...parsed.typeAccuracy,
    });
    hasRecognizedSection = true;
  }
  if (Array.isArray(parsed.weeklyHistory)) {
    activeAdapter.setItem(WEEKLY_HISTORY_KEY, JSON.stringify(parsed.weeklyHistory));
    hasRecognizedSection = true;
  }

  if (!hasRecognizedSection) {
    throw new Error('복원할 학습 기록 항목을 찾지 못했습니다.');
  }

  return {
    accuracyCount: Object.keys(loadAccuracyLog()).length,
    srsCount: Object.keys(loadSrsState()).length,
    historyCount: loadQuizHistory().length + loadWeeklyHistory().length,
  };
}
