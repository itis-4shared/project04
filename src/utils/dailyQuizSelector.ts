import {
  QUIZ_TYPES,
  type AccuracyLogMap,
  type DayData,
  type QuizItem,
} from '../types/study';

export const DAILY_QUIZ_COUNT = 5;

function scoreCandidate(
  quiz: QuizItem,
  accuracyLog: AccuracyLogMap,
  excludeQuizIds: ReadonlySet<number>
): number {
  const excludedPenalty = excludeQuizIds.has(quiz.id) ? 100 : 0;
  const stat = accuracyLog[quiz.targetWord];

  let baseScore: number;
  if (!stat || stat.attempts === 0) {
    // Untested words first
    baseScore = 0;
  } else if (stat.wrong > 0) {
    // Missed / weak words second (lower accuracy first)
    baseScore = 1 + stat.correct / stat.attempts;
  } else {
    // Mastered words last
    baseScore = 3 + Math.min(stat.attempts, 5) * 0.1;
  }

  return excludedPenalty + baseScore + Math.random() * 0.35;
}

/**
 * Selects a balanced 5-question daily quiz set (1 per each of the 5 JLPT types)
 * from a Day's Item-Bank pool, prioritizing unseen, untested, and weak words.
 * Legacy 5-question Days are returned intact.
 */
export function selectDailyQuizSet(
  dayData: DayData,
  accuracyLog: AccuracyLogMap,
  excludeQuizIds: ReadonlySet<number> = new Set()
): QuizItem[] {
  const pool = dayData.quizzes ?? [];
  if (pool.length <= DAILY_QUIZ_COUNT) {
    return [...pool];
  }

  const chosen: QuizItem[] = [];
  const usedQuizIds = new Set<number>();
  const usedWords = new Set<string>();

  // First pass: 1 question per each of the 5 standardized JLPT types
  for (const type of QUIZ_TYPES) {
    const typeCandidates = pool
      .filter((q) => q.type === type && !usedQuizIds.has(q.id))
      .sort(
        (a, b) =>
          scoreCandidate(a, accuracyLog, excludeQuizIds) -
          scoreCandidate(b, accuracyLog, excludeQuizIds)
      );

    if (typeCandidates.length === 0) continue;

    const distinctWordPick = typeCandidates.find((q) => !usedWords.has(q.targetWord));
    const pick = distinctWordPick ?? typeCandidates[0];
    chosen.push(pick);
    usedQuizIds.add(pick.id);
    usedWords.add(pick.targetWord);
  }

  // Defensive fill if a malformed pool lacked one of the 5 types
  if (chosen.length < DAILY_QUIZ_COUNT) {
    const remainder = pool
      .filter((q) => !usedQuizIds.has(q.id))
      .sort(
        (a, b) =>
          scoreCandidate(a, accuracyLog, excludeQuizIds) -
          scoreCandidate(b, accuracyLog, excludeQuizIds)
      );
    for (const q of remainder) {
      if (chosen.length >= DAILY_QUIZ_COUNT) break;
      chosen.push(q);
      usedQuizIds.add(q.id);
      usedWords.add(q.targetWord);
    }
  }

  return chosen;
}
