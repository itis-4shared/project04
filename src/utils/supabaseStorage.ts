import { supabase } from '../lib/supabase';
import {
  JLPT_LEVELS,
  type AccuracyLogEntry,
  type AccuracyLogMap,
  type AdminMemberOverview,
  type JlptLevel,
  type QuizResultItem,
  type QuizResultRecord,
  type SignupCapacity,
  type SrsCardState,
  type SrsStateMap,
  type TypeAccuracyMap,
  type UserProfile,
  type UserSettings,
  type WeeklyQuizMode,
  type WeeklyQuizResultRecord,
} from '../types/study';
import {
  ACCURACY_LOG_KEY,
  CHECKED_WORDS_KEY,
  QUIZ_HISTORY_KEY,
  SETTINGS_KEY,
  SRS_STATE_KEY,
  TYPE_ACCURACY_KEY,
  WEEKLY_HISTORY_KEY,
  createEmptyTypeAccuracy,
  setStorageAdapter,
  type StorageAdapter,
} from './storage';

const LEVEL_SET = new Set<string>(JLPT_LEVELS);

function isJlptLevel(value: unknown): value is JlptLevel {
  return typeof value === 'string' && LEVEL_SET.has(value);
}

interface ProfileRow {
  user_id: string;
  username: string;
  jlpt_level: string | null;
  current_day: number;
  progress_by_level: Record<string, number> | null;
  show_furigana: boolean;
  checked_words: Record<string, Record<string, string[]>> | null;
  type_accuracy: Record<string, TypeAccuracyMap> | null;
}

interface WordStatRow {
  user_id: string;
  level: string;
  word: string;
  reading: string;
  meaning: string;
  attempts: number;
  correct: number;
  wrong: number;
  last_date: string;
  note: string | null;
}

interface SrsCardRow {
  user_id: string;
  level: string;
  word: string;
  ruby: string | null;
  reading: string;
  meaning: string;
  shinjitai_note: string | null;
  example_jp_ruby: string | null;
  example_ko: string | null;
  interval_days: number;
  ease_factor: number;
  repetitions: number;
  lapses: number;
  due_date: string;
  last_reviewed_date: string | null;
}

interface QuizHistoryRow {
  user_id: string;
  level: string;
  kind: 'daily' | 'weekly';
  day: number | null;
  week_id: string | null;
  mode: string | null;
  source_days: number[] | null;
  quiz_date: string;
  completed_at: string;
  correct_count: number;
  total_count: number;
  missed_word_ids: string[] | null;
  items_json: QuizResultItem[] | null;
}

function rowToProfile(row: ProfileRow): UserProfile {
  const progressByLevel: Partial<Record<JlptLevel, number>> = {};
  if (row.progress_by_level && typeof row.progress_by_level === 'object') {
    for (const [k, v] of Object.entries(row.progress_by_level)) {
      if (isJlptLevel(k) && typeof v === 'number' && Number.isFinite(v) && v >= 1) {
        progressByLevel[k] = Math.floor(v);
      }
    }
  }
  return {
    userId: row.user_id,
    username: row.username,
    jlptLevel: isJlptLevel(row.jlpt_level) ? row.jlpt_level : null,
    currentDay: Math.max(1, Number(row.current_day) || 1),
    progressByLevel,
    showFurigana: typeof row.show_furigana === 'boolean' ? row.show_furigana : true,
  };
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function localCacheKey(userId: string, level: JlptLevel, key: string): string {
  return `jlpt_v2_${userId}_${level}_${key}`;
}

function writeLocalCache(userId: string, level: JlptLevel, key: string, value: string): void {
  try {
    window.localStorage.setItem(localCacheKey(userId, level, key), value);
  } catch {
    // ignore storage quota errors
  }
}

function removeLocalCache(userId: string, level: JlptLevel, key: string): void {
  try {
    window.localStorage.removeItem(localCacheKey(userId, level, key));
  } catch {
    // ignore storage quota errors
  }
}

function readLocalCache(userId: string, level: JlptLevel, key: string): string | null {
  try {
    return window.localStorage.getItem(localCacheKey(userId, level, key));
  } catch {
    return null;
  }
}

function accuracyEntryEqual(a: AccuracyLogEntry, b: AccuracyLogEntry): boolean {
  return (
    a.word === b.word &&
    a.reading === b.reading &&
    a.meaning === b.meaning &&
    a.attempts === b.attempts &&
    a.correct === b.correct &&
    a.wrong === b.wrong &&
    a.lastDate === b.lastDate &&
    (a.note ?? '') === (b.note ?? '')
  );
}

function srsCardEqual(a: SrsCardState, b: SrsCardState): boolean {
  return (
    a.word === b.word &&
    (a.ruby ?? '') === (b.ruby ?? '') &&
    a.reading === b.reading &&
    a.meaning === b.meaning &&
    (a.shinjitaiNote ?? '') === (b.shinjitaiNote ?? '') &&
    (a.exampleJpRuby ?? '') === (b.exampleJpRuby ?? '') &&
    (a.exampleKo ?? '') === (b.exampleKo ?? '') &&
    a.intervalDays === b.intervalDays &&
    a.easeFactor === b.easeFactor &&
    a.repetitions === b.repetitions &&
    a.lapses === b.lapses &&
    a.dueDate === b.dueDate &&
    (a.lastReviewedDate ?? '') === (b.lastReviewedDate ?? '')
  );
}

let activeSyncContext: {
  userId: string;
  level: JlptLevel;
} | null = null;

/**
 * Fetches the authenticated user's profile row or inserts one if missing.
 */
export async function fetchOrCreateProfile(
  userId: string,
  fallbackUsername: string
): Promise<UserProfile> {
  if (!supabase) {
    throw new Error('Supabase 연결 설정이 되어 있지 않습니다.');
  }

  const { data, error } = await supabase
    .from('profiles')
    .select(
      'user_id, username, jlpt_level, current_day, progress_by_level, show_furigana, checked_words, type_accuracy'
    )
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (data) {
    return rowToProfile(data as ProfileRow);
  }

  const { data: created, error: insertError } = await supabase
    .from('profiles')
    .insert({
      user_id: userId,
      username: fallbackUsername,
      jlpt_level: null,
      current_day: 1,
      progress_by_level: {},
      show_furigana: true,
      checked_words: {},
      type_accuracy: {},
    })
    .select(
      'user_id, username, jlpt_level, current_day, progress_by_level, show_furigana, checked_words, type_accuracy'
    )
    .single();

  if (insertError) {
    throw insertError;
  }

  return rowToProfile(created as ProfileRow);
}

/**
 * Updates the user's active JLPT level and registers it in `public.active_levels`
 * so GitHub Actions automatically generates content for active learner levels.
 */
export async function updateUserLevel(
  userId: string,
  level: JlptLevel
): Promise<UserProfile> {
  if (!supabase) {
    throw new Error('Supabase 연결 설정이 되어 있지 않습니다.');
  }

  const { data: existing, error: fetchError } = await supabase
    .from('profiles')
    .select('progress_by_level')
    .eq('user_id', userId)
    .single();

  if (fetchError) {
    throw fetchError;
  }

  const prevProgress =
    (existing?.progress_by_level as Record<string, number> | null) ?? {};
  const nextDay =
    typeof prevProgress[level] === 'number' && prevProgress[level] >= 1
      ? Math.floor(prevProgress[level])
      : 1;

  const { data: updated, error: updateError } = await supabase
    .from('profiles')
    .update({
      jlpt_level: level,
      current_day: nextDay,
      progress_by_level: prevProgress,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .select(
      'user_id, username, jlpt_level, current_day, progress_by_level, show_furigana, checked_words, type_accuracy'
    )
    .single();

  if (updateError) {
    throw updateError;
  }

  // Register level in active_levels (non-fatal if network flakes)
  const { error: activeErr } = await supabase
    .from('active_levels')
    .upsert({ level, updated_at: new Date().toISOString() }, { onConflict: 'level' });
  if (activeErr) {
    console.warn('[active_levels] upsert failed:', activeErr.message);
  }

  return rowToProfile(updated as ProfileRow);
}

export async function updateUserCurrentDay(
  userId: string,
  level: JlptLevel,
  day: number
): Promise<void> {
  if (!supabase) return;

  const { data: existing, error: fetchError } = await supabase
    .from('profiles')
    .select('progress_by_level')
    .eq('user_id', userId)
    .single();

  if (fetchError) {
    console.warn('[profiles] failed to read progress_by_level:', fetchError.message);
    return;
  }

  const prevProgress =
    (existing?.progress_by_level as Record<string, number> | null) ?? {};
  const nextProgress = {
    ...prevProgress,
    [level]: day,
  };

  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      current_day: day,
      progress_by_level: nextProgress,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId);

  if (updateError) {
    console.warn('[profiles] failed to update current_day:', updateError.message);
  }
}

/**
 * Hydrates `SupabaseStorageAdapter` with the authenticated user's records for `level`,
 * swaps it into `storage.ts` via `setStorageAdapter`, and returns the latest profile.
 */
export async function hydrateUserLevelStorage(
  userId: string,
  level: JlptLevel
): Promise<UserProfile> {
  if (!supabase) {
    throw new Error('Supabase 연결 설정이 되어 있지 않습니다.');
  }

  activeSyncContext = { userId, level };

  const [profileRes, wordStatsRes, srsRes, historyRes] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'user_id, username, jlpt_level, current_day, progress_by_level, show_furigana, checked_words, type_accuracy'
      )
      .eq('user_id', userId)
      .single(),
    supabase
      .from('user_word_stats')
      .select('user_id, level, word, reading, meaning, attempts, correct, wrong, last_date, note')
      .eq('user_id', userId)
      .eq('level', level),
    supabase
      .from('user_srs_cards')
      .select(
        'user_id, level, word, ruby, reading, meaning, shinjitai_note, example_jp_ruby, example_ko, interval_days, ease_factor, repetitions, lapses, due_date, last_reviewed_date'
      )
      .eq('user_id', userId)
      .eq('level', level),
    supabase
      .from('user_quiz_history')
      .select(
        'user_id, level, kind, day, week_id, mode, source_days, quiz_date, completed_at, correct_count, total_count, missed_word_ids, items_json'
      )
      .eq('user_id', userId)
      .eq('level', level)
      .order('completed_at', { ascending: false })
      .limit(50),
  ]);

  if (profileRes.error) throw profileRes.error;
  if (wordStatsRes.error) throw wordStatsRes.error;
  if (srsRes.error) throw srsRes.error;
  if (historyRes.error) throw historyRes.error;

  const profileRow = profileRes.data as ProfileRow;

  const accuracyMap: AccuracyLogMap = {};
  for (const row of (wordStatsRes.data ?? []) as WordStatRow[]) {
    accuracyMap[row.word] = {
      word: row.word,
      reading: row.reading,
      meaning: row.meaning,
      attempts: row.attempts,
      correct: row.correct,
      wrong: row.wrong,
      lastDate: row.last_date,
      ...(row.note ? { note: row.note } : {}),
    };
  }

  const srsMap: SrsStateMap = {};
  for (const row of (srsRes.data ?? []) as SrsCardRow[]) {
    srsMap[row.word] = {
      word: row.word,
      ...(row.ruby ? { ruby: row.ruby } : {}),
      reading: row.reading,
      meaning: row.meaning,
      ...(row.shinjitai_note ? { shinjitaiNote: row.shinjitai_note } : {}),
      ...(row.example_jp_ruby ? { exampleJpRuby: row.example_jp_ruby } : {}),
      ...(row.example_ko ? { exampleKo: row.example_ko } : {}),
      intervalDays: row.interval_days,
      easeFactor: row.ease_factor,
      repetitions: row.repetitions,
      lapses: row.lapses,
      dueDate: row.due_date,
      lastReviewedDate: row.last_reviewed_date,
    };
  }

  const dailyHistory: QuizResultRecord[] = [];
  const weeklyHistory: WeeklyQuizResultRecord[] = [];
  const syncedDailyTimestamps = new Set<string>();
  const syncedWeeklyTimestamps = new Set<string>();

  for (const row of (historyRes.data ?? []) as QuizHistoryRow[]) {
    if (row.kind === 'daily') {
      dailyHistory.push({
        day: row.day ?? 1,
        date: row.quiz_date,
        completedAt: row.completed_at,
        correctCount: row.correct_count,
        totalCount: row.total_count,
        missedWordIds: Array.isArray(row.missed_word_ids) ? row.missed_word_ids : [],
        items: Array.isArray(row.items_json) ? row.items_json : [],
      });
      syncedDailyTimestamps.add(row.completed_at);
    } else {
      weeklyHistory.push({
        weekId: row.week_id ?? 'RECENT-WRONG',
        date: row.quiz_date,
        sourceDays: Array.isArray(row.source_days) ? row.source_days : [],
        mode: (row.mode === 'recent_wrong' ? 'recent_wrong' : 'official') as WeeklyQuizMode,
        completedAt: row.completed_at,
        correctCount: row.correct_count,
        totalCount: row.total_count,
        items: Array.isArray(row.items_json) ? row.items_json : [],
      });
      syncedWeeklyTimestamps.add(row.completed_at);
    }
  }

  let allCheckedWords: Record<string, Record<string, string[]>> =
    profileRow.checked_words && typeof profileRow.checked_words === 'object'
      ? { ...profileRow.checked_words }
      : {};
  let allTypeAccuracy: Record<string, TypeAccuracyMap> =
    profileRow.type_accuracy && typeof profileRow.type_accuracy === 'object'
      ? { ...profileRow.type_accuracy }
      : {};

  const levelCheckedWords = allCheckedWords[level] ?? {};
  const levelTypeAccuracy: TypeAccuracyMap = allTypeAccuracy[level]
    ? { ...createEmptyTypeAccuracy(), ...allTypeAccuracy[level] }
    : createEmptyTypeAccuracy();
  const settings: UserSettings = {
    showFurigana: typeof profileRow.show_furigana === 'boolean' ? profileRow.show_furigana : true,
  };

  let lastSyncedAccuracy: AccuracyLogMap = JSON.parse(JSON.stringify(accuracyMap));
  let lastSyncedSrs: SrsStateMap = JSON.parse(JSON.stringify(srsMap));

  const memoryCache = new Map<string, string>([
    [ACCURACY_LOG_KEY, JSON.stringify(accuracyMap)],
    [SRS_STATE_KEY, JSON.stringify(srsMap)],
    [QUIZ_HISTORY_KEY, JSON.stringify(dailyHistory)],
    [WEEKLY_HISTORY_KEY, JSON.stringify(weeklyHistory)],
    [CHECKED_WORDS_KEY, JSON.stringify(levelCheckedWords)],
    [TYPE_ACCURACY_KEY, JSON.stringify(levelTypeAccuracy)],
    [SETTINGS_KEY, JSON.stringify(settings)],
  ]);

  for (const [k, v] of memoryCache.entries()) {
    writeLocalCache(userId, level, k, v);
  }

  // Serialized write queues per logical key so rapid updates never race
  const queues = new Map<string, Promise<void>>();
  const enqueueSync = (queueKey: string, task: () => Promise<void>) => {
    if (activeSyncContext?.userId !== userId || activeSyncContext?.level !== level) {
      return;
    }
    const prev = queues.get(queueKey) ?? Promise.resolve();
    const next = prev
      .then(task)
      .catch((err) => {
        console.warn(`[SupabaseSync:${queueKey}]`, err);
      });
    queues.set(queueKey, next);
  };

  const client = supabase;

  const adapter: StorageAdapter = {
    getItem(key) {
      const cached = memoryCache.get(key);
      if (cached !== undefined) return cached;
      return readLocalCache(userId, level, key);
    },

    setItem(key, value) {
      memoryCache.set(key, value);
      writeLocalCache(userId, level, key, value);

      if (key === ACCURACY_LOG_KEY) {
        enqueueSync(key, async () => {
          const nextMap = safeJsonParse<AccuracyLogMap>(value, {});
          const prevMap = lastSyncedAccuracy;
          const upserts: WordStatRow[] = [];
          const deletes: string[] = [];
          const nowIso = new Date().toISOString();

          for (const [wordKey, entry] of Object.entries(nextMap)) {
            const prev = prevMap[wordKey];
            if (!prev || !accuracyEntryEqual(prev, entry)) {
              upserts.push({
                user_id: userId,
                level,
                word: entry.word,
                reading: entry.reading,
                meaning: entry.meaning,
                attempts: entry.attempts,
                correct: entry.correct,
                wrong: entry.wrong,
                last_date: entry.lastDate,
                note: entry.note ?? null,
              });
            }
          }
          for (const wordKey of Object.keys(prevMap)) {
            if (!nextMap[wordKey]) deletes.push(wordKey);
          }

          if (upserts.length > 0) {
            const { error } = await client
              .from('user_word_stats')
              .upsert(
                upserts.map((row) => ({ ...row, updated_at: nowIso })),
                { onConflict: 'user_id,level,word' }
              );
            if (error) throw error;
          }
          if (deletes.length > 0) {
            const { error } = await client
              .from('user_word_stats')
              .delete()
              .eq('user_id', userId)
              .eq('level', level)
              .in('word', deletes);
            if (error) throw error;
          }
          lastSyncedAccuracy = JSON.parse(JSON.stringify(nextMap));
        });
        return;
      }

      if (key === SRS_STATE_KEY) {
        enqueueSync(key, async () => {
          const nextMap = safeJsonParse<SrsStateMap>(value, {});
          const prevMap = lastSyncedSrs;
          const upserts: SrsCardRow[] = [];
          const deletes: string[] = [];
          const nowIso = new Date().toISOString();

          for (const [wordKey, card] of Object.entries(nextMap)) {
            const prev = prevMap[wordKey];
            if (!prev || !srsCardEqual(prev, card)) {
              upserts.push({
                user_id: userId,
                level,
                word: card.word,
                ruby: card.ruby ?? null,
                reading: card.reading,
                meaning: card.meaning,
                shinjitai_note: card.shinjitaiNote ?? null,
                example_jp_ruby: card.exampleJpRuby ?? null,
                example_ko: card.exampleKo ?? null,
                interval_days: card.intervalDays,
                ease_factor: card.easeFactor,
                repetitions: card.repetitions,
                lapses: card.lapses,
                due_date: card.dueDate,
                last_reviewed_date: card.lastReviewedDate,
              });
            }
          }
          for (const wordKey of Object.keys(prevMap)) {
            if (!nextMap[wordKey]) deletes.push(wordKey);
          }

          if (upserts.length > 0) {
            const { error } = await client
              .from('user_srs_cards')
              .upsert(
                upserts.map((row) => ({ ...row, updated_at: nowIso })),
                { onConflict: 'user_id,level,word' }
              );
            if (error) throw error;
          }
          if (deletes.length > 0) {
            const { error } = await client
              .from('user_srs_cards')
              .delete()
              .eq('user_id', userId)
              .eq('level', level)
              .in('word', deletes);
            if (error) throw error;
          }
          lastSyncedSrs = JSON.parse(JSON.stringify(nextMap));
        });
        return;
      }

      if (key === QUIZ_HISTORY_KEY) {
        enqueueSync(key, async () => {
          const list = safeJsonParse<QuizResultRecord[]>(value, []);
          const toInsert = list
            .filter((rec) => rec.completedAt && !syncedDailyTimestamps.has(rec.completedAt))
            .map((rec) => ({
              user_id: userId,
              level,
              kind: 'daily' as const,
              day: rec.day,
              week_id: null,
              mode: null,
              source_days: null,
              quiz_date: rec.date,
              completed_at: rec.completedAt,
              correct_count: rec.correctCount,
              total_count: rec.totalCount,
              missed_word_ids: rec.missedWordIds,
              items_json: rec.items,
            }));

          if (toInsert.length > 0) {
            const { error } = await client
              .from('user_quiz_history')
              .upsert(toInsert, {
                onConflict: 'user_id,level,kind,completed_at',
                ignoreDuplicates: true,
              });
            if (error) throw error;
            for (const row of toInsert) {
              syncedDailyTimestamps.add(row.completed_at);
            }
          }
        });
        return;
      }

      if (key === WEEKLY_HISTORY_KEY) {
        enqueueSync(key, async () => {
          const list = safeJsonParse<WeeklyQuizResultRecord[]>(value, []);
          const toInsert = list
            .filter((rec) => rec.completedAt && !syncedWeeklyTimestamps.has(rec.completedAt))
            .map((rec) => ({
              user_id: userId,
              level,
              kind: 'weekly' as const,
              day: null,
              week_id: rec.weekId,
              mode: rec.mode,
              source_days: rec.sourceDays,
              quiz_date: rec.date,
              completed_at: rec.completedAt,
              correct_count: rec.correctCount,
              total_count: rec.totalCount,
              missed_word_ids: [],
              items_json: rec.items,
            }));

          if (toInsert.length > 0) {
            const { error } = await client
              .from('user_quiz_history')
              .upsert(toInsert, {
                onConflict: 'user_id,level,kind,completed_at',
                ignoreDuplicates: true,
              });
            if (error) throw error;
            for (const row of toInsert) {
              syncedWeeklyTimestamps.add(row.completed_at);
            }
          }
        });
        return;
      }

      if (key === CHECKED_WORDS_KEY) {
        enqueueSync(key, async () => {
          const nextChecked = safeJsonParse<Record<string, string[]>>(value, {});
          allCheckedWords = {
            ...allCheckedWords,
            [level]: nextChecked,
          };
          const { error } = await client
            .from('profiles')
            .update({
              checked_words: allCheckedWords,
              updated_at: new Date().toISOString(),
            })
            .eq('user_id', userId);
          if (error) throw error;
        });
        return;
      }

      if (key === TYPE_ACCURACY_KEY) {
        enqueueSync(key, async () => {
          const nextType = safeJsonParse<TypeAccuracyMap>(
            value,
            createEmptyTypeAccuracy()
          );
          allTypeAccuracy = {
            ...allTypeAccuracy,
            [level]: nextType,
          };
          const { error } = await client
            .from('profiles')
            .update({
              type_accuracy: allTypeAccuracy,
              updated_at: new Date().toISOString(),
            })
            .eq('user_id', userId);
          if (error) throw error;
        });
        return;
      }

      if (key === SETTINGS_KEY) {
        enqueueSync(key, async () => {
          const nextSettings = safeJsonParse<UserSettings>(value, {
            showFurigana: true,
          });
          const { error } = await client
            .from('profiles')
            .update({
              show_furigana: nextSettings.showFurigana,
              updated_at: new Date().toISOString(),
            })
            .eq('user_id', userId);
          if (error) throw error;
        });
      }
    },

    removeItem(key) {
      memoryCache.delete(key);
      removeLocalCache(userId, level, key);
    },
  };

  setStorageAdapter(adapter);
  return rowToProfile(profileRow);
}

export function clearActiveSyncContext(): void {
  activeSyncContext = null;
}

/**
 * Fetches current/max signup capacity from Supabase (zero-PII public RPC).
 */
export async function fetchSignupCapacity(): Promise<SignupCapacity | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('get_signup_capacity');
  if (error || !data || typeof data !== 'object') {
    if (error) console.warn('[get_signup_capacity]', error.message);
    return null;
  }
  const parsed = data as Partial<SignupCapacity>;
  return {
    current_users: Number(parsed.current_users) || 0,
    max_users: Number(parsed.max_users) || 5,
    is_full: Boolean(parsed.is_full),
  };
}

/**
 * Fetches member overview rows for admin accounts (`app_metadata.role = 'admin'`).
 */
export async function fetchAdminMemberOverview(): Promise<AdminMemberOverview[]> {
  if (!supabase) {
    throw new Error('Supabase 연결 설정이 되어 있지 않습니다.');
  }
  const { data, error } = await supabase.rpc('get_admin_member_overview');
  if (error) {
    throw error;
  }
  return Array.isArray(data) ? (data as AdminMemberOverview[]) : [];
}
