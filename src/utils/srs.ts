import type { SrsCardState, SrsRating } from '../types/study';

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalToday(): string {
  return formatLocalDate(new Date());
}

/**
 * Adds calendar days to a YYYY-MM-DD date string without UTC drift.
 */
export function addDaysToDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return formatLocalDate(dt);
}

export function isCardDue(card: SrsCardState, today = getLocalToday()): boolean {
  return card.dueDate <= today;
}

export function createSrsCard(params: {
  word: string;
  ruby?: string;
  reading: string;
  meaning: string;
  shinjitaiNote?: string;
  exampleJpRuby?: string;
  exampleKo?: string;
  today?: string;
}): SrsCardState {
  const today = params.today ?? getLocalToday();
  return {
    word: params.word,
    ruby: params.ruby,
    reading: params.reading,
    meaning: params.meaning,
    shinjitaiNote: params.shinjitaiNote,
    exampleJpRuby: params.exampleJpRuby,
    exampleKo: params.exampleKo,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    dueDate: today,
    lastReviewedDate: null,
  };
}

/**
 * Applies a lightweight SM-2 interval update for an SRS review rating.
 */
export function reviewSrsCard(
  card: SrsCardState,
  rating: SrsRating,
  today = getLocalToday()
): SrsCardState {
  if (rating === 'again') {
    return {
      ...card,
      intervalDays: 0,
      repetitions: 0,
      lapses: card.lapses + 1,
      easeFactor: Math.max(1.3, Number((card.easeFactor - 0.2).toFixed(2))),
      dueDate: today,
      lastReviewedDate: today,
    };
  }

  if (rating === 'good') {
    const nextReps = card.repetitions + 1;
    let nextInterval: number;
    if (nextReps === 1) nextInterval = 1;
    else if (nextReps === 2) nextInterval = 3;
    else nextInterval = Math.min(60, Math.max(4, Math.round(card.intervalDays * card.easeFactor)));

    return {
      ...card,
      intervalDays: nextInterval,
      repetitions: nextReps,
      dueDate: addDaysToDate(today, nextInterval),
      lastReviewedDate: today,
    };
  }

  // rating === 'easy'
  const nextReps = card.repetitions + 1;
  const nextEase = Math.min(3.0, Number((card.easeFactor + 0.15).toFixed(2)));
  let nextInterval: number;
  if (nextReps === 1) nextInterval = 3;
  else if (nextReps === 2) nextInterval = 7;
  else nextInterval = Math.min(90, Math.max(7, Math.round(card.intervalDays * nextEase * 1.3)));

  return {
    ...card,
    intervalDays: nextInterval,
    easeFactor: nextEase,
    repetitions: nextReps,
    dueDate: addDaysToDate(today, nextInterval),
    lastReviewedDate: today,
  };
}

export function previewNextIntervalLabel(
  card: SrsCardState,
  rating: SrsRating,
  today = getLocalToday()
): string {
  const next = reviewSrsCard(card, rating, today);
  if (next.intervalDays <= 0) return '오늘 다시';
  return `${next.intervalDays}일 후`;
}
