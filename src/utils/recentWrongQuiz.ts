import type {
  AccuracyLogMap,
  DayData,
  QuizItem,
  SrsStateMap,
  WeeklyQuizData,
  WeeklyQuizItem,
} from '../types/study';
import { shuffleArray } from './shuffle';
import { addDaysToDate, getLocalToday, isCardDue } from './srs';

const HIRAGANA_DISTRACTOR_FALLBACKS = [
  'しゅうり',
  'しゅり',
  'しょうり',
  'じゅうり',
  'こうかん',
  'わりびき',
  'けいやく',
  'かいさつ',
  'うんちん',
  'ちえん',
  'まんせき',
  'おうふく',
];

function makeReadingDistractors(
  correctReading: string,
  allReadings: string[]
): string[] {
  const pool = new Set<string>();
  for (const r of shuffleArray(allReadings)) {
    if (r !== correctReading && /^[\u3041-\u3096ー]+$/.test(r)) {
      pool.add(r);
    }
    if (pool.size >= 3) break;
  }
  if (pool.size < 3) {
    for (const r of shuffleArray(HIRAGANA_DISTRACTOR_FALLBACKS)) {
      if (r !== correctReading) pool.add(r);
      if (pool.size >= 3) break;
    }
  }
  return Array.from(pool).slice(0, 3);
}

interface CandidateWord {
  word: string;
  reading: string;
  meaning: string;
  priority: number;
  lastDate: string;
}

/**
 * Generates an on-demand review quiz from localStorage wrong answers, due SRS cards,
 * and recently studied 7-day vocabulary without requiring a Gemini API call.
 */
export function buildRecentWrongQuiz(params: {
  accuracyLog: AccuracyLogMap;
  srsState: SrsStateMap;
  recentDays: DayData[];
  maxQuestions?: number;
}): WeeklyQuizData {
  const { accuracyLog, srsState, recentDays, maxQuestions = 10 } = params;
  const today = getLocalToday();
  const sevenDaysAgo = addDaysToDate(today, -7);

  const dayQuizMap = new Map<string, QuizItem>();
  for (const day of recentDays) {
    for (const q of day.quizzes) {
      if (!dayQuizMap.has(q.targetWord)) {
        dayQuizMap.set(q.targetWord, q);
      }
    }
  }

  const candidateMap = new Map<string, CandidateWord>();

  for (const entry of Object.values(accuracyLog)) {
    const isRecent = entry.lastDate >= sevenDaysAgo;
    const rate = entry.attempts > 0 ? entry.correct / entry.attempts : 0;
    let priority = 3;
    if (entry.wrong > 0 && isRecent) priority = 0;
    else if (entry.wrong > 0) priority = 1;
    else if (isRecent) priority = 3;
    else continue;

    // Slightly favor lower accuracy items
    candidateMap.set(entry.word, {
      word: entry.word,
      reading: entry.reading,
      meaning: entry.meaning,
      priority: priority + rate * 0.5,
      lastDate: entry.lastDate,
    });
  }

  for (const card of Object.values(srsState)) {
    if (candidateMap.has(card.word)) {
      const existing = candidateMap.get(card.word)!;
      if (isCardDue(card, today)) {
        existing.priority = Math.min(existing.priority, 0.8);
      }
      continue;
    }
    candidateMap.set(card.word, {
      word: card.word,
      reading: card.reading,
      meaning: card.meaning,
      priority: isCardDue(card, today) ? 1.5 : 2.5,
      lastDate: card.dueDate,
    });
  }

  for (const day of recentDays) {
    for (const w of day.words) {
      if (!candidateMap.has(w.kanji)) {
        candidateMap.set(w.kanji, {
          word: w.kanji,
          reading: w.reading,
          meaning: w.meaning_ko,
          priority: 4,
          lastDate: day.date,
        });
      }
    }
  }

  const sortedCandidates = Array.from(candidateMap.values()).sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.lastDate.localeCompare(a.lastDate);
  });

  const hasKanjiRe = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
  const allReadings = Array.from(candidateMap.values()).map((c) => c.reading);
  const selected = sortedCandidates
    .filter((cand) => dayQuizMap.has(cand.word) || hasKanjiRe.test(cand.word))
    .slice(0, maxQuestions);

  const quizzes: WeeklyQuizItem[] = selected.map((cand, idx) => {
    const existing = dayQuizMap.get(cand.word);
    if (existing) {
      return {
        id: idx + 1,
        type: existing.type,
        target_word_id: existing.word_id,
        targetWord: existing.targetWord,
        targetReading: existing.targetReading,
        targetMeaning: existing.targetMeaning,
        instruction_ko: existing.instruction_ko,
        prompt_ruby: existing.prompt_ruby,
        choices: [...existing.choices],
        answer_index: existing.answer_index,
        translation_ko: existing.translation_ko,
        explanation_ko: existing.explanation_ko,
        choice_details_ko: [...existing.choice_details_ko],
      };
    }

    const distractors = makeReadingDistractors(cand.reading, allReadings);
    const choices = [cand.reading, ...distractors];
    const details = [
      `${cand.word}(${cand.reading}) — ${cand.meaning}. 정답입니다.`,
      ...distractors.map((d) => `${d} — 올바른 읽기가 아닙니다.`),
    ];

    return {
      id: idx + 1,
      type: 'kanji_reading',
      target_word_id: `local-${idx + 1}`,
      targetWord: cand.word,
      targetReading: cand.reading,
      targetMeaning: cand.meaning,
      instruction_ko: '밑줄 친 한자의 올바른 읽기를 고르세요.',
      prompt_ruby: `【 <u>${cand.word}</u> 】`,
      choices,
      answer_index: 0,
      translation_ko: `${cand.word} (${cand.meaning})`,
      explanation_ko: `${cand.word}(${cand.reading})는 '${cand.meaning}'라는 뜻입니다. 오답 또는 최근 복습 기록에서 자동 추출된 문항입니다.`,
      choice_details_ko: details,
    };
  });

  return {
    week_id: 'RECENT-WRONG',
    date: today,
    title: '내 최근 오답 집중 복습',
    source_days: [...new Set(recentDays.map((d) => d.day))].sort((a, b) => a - b),
    quizzes,
  };
}
