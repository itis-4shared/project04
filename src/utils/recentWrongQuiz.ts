import {
  QUIZ_TYPES,
  type AccuracyLogMap,
  type DayData,
  type QuizItem,
  type SrsStateMap,
  type WeeklyQuizData,
  type WeeklyQuizItem,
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

function toWeeklyQuizItem(q: QuizItem, id: number): WeeklyQuizItem {
  return {
    id,
    type: q.type,
    target_word_id: q.word_id,
    targetWord: q.targetWord,
    targetReading: q.targetReading,
    targetMeaning: q.targetMeaning,
    instruction_ko: q.instruction_ko,
    prompt_ruby: q.prompt_ruby,
    choices: [...q.choices],
    answer_index: q.answer_index,
    translation_ko: q.translation_ko,
    explanation_ko: q.explanation_ko,
    choice_details_ko: [...q.choice_details_ko],
  };
}

function scoreWordWeakness(
  word: string,
  accuracyLog: AccuracyLogMap,
  srsState: SrsStateMap,
  today: string,
  sevenDaysAgo: string
): number {
  const entry = accuracyLog[word];
  const card = srsState[word];
  const due = card ? isCardDue(card, today) : false;

  if (entry && entry.wrong > 0 && entry.lastDate >= sevenDaysAgo) {
    return 0 + (entry.correct / Math.max(1, entry.attempts)) * 0.4;
  }
  if (entry && entry.wrong > 0) {
    return 1 + (entry.correct / Math.max(1, entry.attempts)) * 0.4;
  }
  if (due) {
    return 1.2;
  }
  if (!entry || entry.attempts === 0) {
    return 2;
  }
  return 3.5 + entry.correct / Math.max(1, entry.attempts);
}

/**
 * Generates an on-demand 5-type balanced review exam from studied Days' Item-Bank
 * pools, weighted by recent wrong answers, due SRS cards, and untested words.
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

  // Deduplicate verified Item-Bank questions by word + quiz type
  const verifiedPoolMap = new Map<string, { quiz: QuizItem; score: number }>();
  const allReadingsSet = new Set<string>();

  for (const day of recentDays) {
    for (const w of day.words) {
      allReadingsSet.add(w.reading);
    }
    for (const q of day.quizzes) {
      allReadingsSet.add(q.targetReading);
      const dedupeKey = `${q.targetWord}::${q.type}`;
      if (!verifiedPoolMap.has(dedupeKey)) {
        verifiedPoolMap.set(dedupeKey, {
          quiz: q,
          score:
            scoreWordWeakness(q.targetWord, accuracyLog, srsState, today, sevenDaysAgo) +
            Math.random() * 0.25,
        });
      }
    }
  }

  const verifiedList = Array.from(verifiedPoolMap.values()).sort(
    (a, b) => a.score - b.score
  );
  const perTypeCap = Math.max(1, Math.ceil(maxQuestions / QUIZ_TYPES.length));

  const pickedVerified: QuizItem[] = [];
  const usedKeys = new Set<string>();
  const usedWords = new Set<string>();

  // Pass 1: balance evenly across all 5 JLPT quiz types
  for (const type of QUIZ_TYPES) {
    const candidates = verifiedList.filter((item) => item.quiz.type === type);
    let addedForType = 0;
    for (const cand of candidates) {
      if (addedForType >= perTypeCap || pickedVerified.length >= maxQuestions) break;
      const key = `${cand.quiz.targetWord}::${cand.quiz.type}`;
      if (usedKeys.has(key) || usedWords.has(cand.quiz.targetWord)) continue;
      pickedVerified.push(cand.quiz);
      usedKeys.add(key);
      usedWords.add(cand.quiz.targetWord);
      addedForType += 1;
    }
  }

  // Pass 2: fill remainder from top-ranked unused verified questions
  for (const cand of verifiedList) {
    if (pickedVerified.length >= maxQuestions) break;
    const key = `${cand.quiz.targetWord}::${cand.quiz.type}`;
    if (usedKeys.has(key)) continue;
    pickedVerified.push(cand.quiz);
    usedKeys.add(key);
    usedWords.add(cand.quiz.targetWord);
  }

  const quizzes: WeeklyQuizItem[] = pickedVerified.map((q, idx) =>
    toWeeklyQuizItem(q, idx + 1)
  );

  // Fallback reading questions only if verified pool is smaller than maxQuestions
  if (quizzes.length < maxQuestions) {
    const hasKanjiRe = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
    const allReadings = Array.from(allReadingsSet);
    const fallbackCandidates = Object.values(accuracyLog)
      .filter((entry) => hasKanjiRe.test(entry.word) && !usedWords.has(entry.word))
      .sort(
        (a, b) =>
          scoreWordWeakness(a.word, accuracyLog, srsState, today, sevenDaysAgo) -
          scoreWordWeakness(b.word, accuracyLog, srsState, today, sevenDaysAgo)
      );

    for (const cand of fallbackCandidates) {
      if (quizzes.length >= maxQuestions) break;
      const distractors = makeReadingDistractors(cand.reading, allReadings);
      const choices = [cand.reading, ...distractors];
      quizzes.push({
        id: quizzes.length + 1,
        type: 'kanji_reading',
        target_word_id: `local-${quizzes.length + 1}`,
        targetWord: cand.word,
        targetReading: cand.reading,
        targetMeaning: cand.meaning,
        instruction_ko: '밑줄 친 한자의 올바른 읽기를 고르세요.',
        prompt_ruby: `【 <u>${cand.word}</u> 】`,
        choices,
        answer_index: 0,
        translation_ko: `${cand.word} (${cand.meaning})`,
        explanation_ko: `${cand.word}(${cand.reading})는 '${cand.meaning}'라는 뜻입니다. 오답 또는 최근 복습 기록에서 자동 추출된 문항입니다.`,
        choice_details_ko: [
          `${cand.word}(${cand.reading}) — ${cand.meaning}. 정답입니다.`,
          ...distractors.map((d) => `${d} — 올바른 읽기가 아닙니다.`),
        ],
      });
      usedWords.add(cand.word);
    }
  }

  return {
    week_id: 'RECENT-WRONG',
    date: today,
    title: '내 최근 오답 집중 복습',
    source_days: [...new Set(recentDays.map((d) => d.day))].sort((a, b) => a - b),
    quizzes,
  };
}
