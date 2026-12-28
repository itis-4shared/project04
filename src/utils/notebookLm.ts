import {
  QUIZ_TYPES,
  QUIZ_TYPE_LABELS,
  QUIZ_TYPE_SHORT_LABELS,
  type DayData,
  type JlptLevel,
  type QuizResultItem,
  type QuizType,
  type WeeklyQuizItem,
} from '../types/study';
import { stripRubyMarkup } from './rubyParser';
import { getTodayDateString } from './storage';

function plainText(input: string): string {
  return input
    .replace(/<\/?u>/g, '')
    .replace(/([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[[^\[\]\n]+\]/g, '$1');
}

export interface QuizTypeSummaryRow {
  type: QuizType;
  label: string;
  attempts: number;
  correct: number;
  ratePct: string;
}

export function summarizeByQuizType(results: QuizResultItem[]): QuizTypeSummaryRow[] {
  return QUIZ_TYPES.map((type) => {
    const bucket = results.filter((r) => r.type === type);
    const attempts = bucket.length;
    const correct = bucket.filter((r) => r.isCorrect).length;
    const ratePct = attempts > 0 ? ((correct / attempts) * 100).toFixed(0) : '-';
    return {
      type,
      label: QUIZ_TYPE_SHORT_LABELS[type],
      attempts,
      correct,
      ratePct,
    };
  });
}

export function buildOneLineSyncText(
  dayData: DayData,
  results: QuizResultItem[],
  dateString = getTodayDateString()
): string {
  const summaryParts = results.map(
    (item) =>
      `${item.targetWord}(${item.targetReading}/${item.targetMeaning}): ${
        item.isCorrect ? 'O' : 'X'
      }`
  );
  return `노트북 정답률 기록 업데이트해줘 [${dateString} ${dayData.title}] ${summaryParts.join(', ')}`;
}

export function buildNotebookLmMarkdown(
  dayData: DayData,
  results: QuizResultItem[],
  dateString = getTodayDateString(),
  level: JlptLevel = 'N3'
): string {
  const correctCount = results.filter((r) => r.isCorrect).length;
  const totalCount = results.length;
  const accuracyPct =
    totalCount > 0 ? ((correctCount / totalCount) * 100).toFixed(1) : '0.0';
  const missed = results.filter((r) => !r.isCorrect);

  const lines: string[] = [
    `# JLPT ${level} Day ${dayData.day} 학습 및 퀴즈 결과 (${dateString})`,
    '',
    '## 1. 퀴즈 결과 및 오답 노트',
    `- **점수**: ${correctCount}/${totalCount} (${accuracyPct}%)`,
    `- **주제**: ${dayData.theme}`,
    '',
  ];

  if (missed.length === 0) {
    lines.push('- 전 문항 정답! 오답이 없습니다.');
  } else {
    lines.push('### 오답 단어 목록');
    for (const item of missed) {
      lines.push(
        `- **${item.targetWord} (${item.targetReading})** — ${item.targetMeaning} [${QUIZ_TYPE_LABELS[item.type]}]`
      );
      lines.push(
        `  - 내 선택: ${plainText(item.selectedText)} / 정답: ${plainText(item.correctText)}`
      );
      lines.push(`  - 해설: ${stripRubyMarkup(item.explanation_ko)}`);
    }
  }

  lines.push('', '## 2. 오늘의 단어 10개 요약표', '');
  lines.push('| 한자 | 요미가나 | 뜻 | 한자 구성(육서·부수) | 신자체·어원 포인트 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const w of dayData.words) {
    const cleanNote = w.shinjitai_note.replace(/\|/g, '\\|');
    const detailSummary = w.kanji_details?.length
      ? w.kanji_details
          .map((d) => `${d.char}(${d.formation}·${d.radical.split('(')[0].trim()})`)
          .join(', ')
          .replace(/\|/g, '\\|')
      : '-';
    lines.push(
      `| ${w.kanji} | ${w.reading} | ${w.meaning_ko} | ${detailSummary} | ${cleanNote} |`
    );
  }

  lines.push(
    '',
    '## 3. 정답률 기록 동기화',
    buildOneLineSyncText(dayData, results, dateString)
  );

  return lines.join('\n');
}

export function buildWeeklyOneLineSyncText(params: {
  dateString: string;
  title: string;
  results: QuizResultItem[];
}): string {
  const { dateString, title, results } = params;
  const summaryParts = results.map(
    (item) =>
      `${item.targetWord}(${item.targetReading}/${item.targetMeaning}): ${
        item.isCorrect ? 'O' : 'X'
      }`
  );
  return `노트북 정답률 기록 업데이트해줘 [${dateString} ${title}] ${summaryParts.join(', ')}`;
}

export function buildWeeklyNotebookLmMarkdown(params: {
  level?: JlptLevel;
  weekId: string;
  dateString: string;
  sourceDays: number[];
  title: string;
  results: QuizResultItem[];
  quizMap?: Map<number, WeeklyQuizItem>;
}): string {
  const { level = 'N3', weekId, dateString, sourceDays, title, results, quizMap } = params;
  const correctCount = results.filter((r) => r.isCorrect).length;
  const totalCount = results.length;
  const accuracyPct =
    totalCount > 0 ? ((correctCount / totalCount) * 100).toFixed(1) : '0.0';
  const missed = results.filter((r) => !r.isCorrect);

  const sortedDays = [...sourceDays].sort((a, b) => a - b);
  const rangeLabel =
    sortedDays.length === 0
      ? '최근 오답·학습 단어'
      : sortedDays.length === 1
        ? `Day ${sortedDays[0]}`
        : `Day ${sortedDays[0]}~${sortedDays[sortedDays.length - 1]}`;

  const typeRows = summarizeByQuizType(results);

  const lines: string[] = [
    `# JLPT ${level} Weekly Quiz 복습 결과 (${weekId} / ${dateString})`,
    '',
    '## 1. 출제 범위 및 5대 유형별 정답률 요약',
    `- **출제 범위**: ${rangeLabel}`,
    `- **총점**: ${correctCount}/${totalCount} (${accuracyPct}%)`,
    '',
    '| 유형 | 정답 / 문항 | 정답률 |',
    '| --- | --- | --- |',
  ];

  for (const row of typeRows) {
    const pctText = row.attempts > 0 ? `${row.ratePct}%` : '-';
    lines.push(`| ${row.label} | ${row.correct} / ${row.attempts} | ${pctText} |`);
  }

  lines.push('', '## 2. 오답 문항 및 취약 단어 복습 노트', '');
  if (missed.length === 0) {
    lines.push('- 전 문항 정답! 이번 주간 복습에 오답이 없습니다.');
  } else {
    for (const item of missed) {
      const refQuiz = quizMap?.get(item.quizId);
      lines.push(
        `- **${item.targetWord} (${item.targetReading})** — ${item.targetMeaning} [${QUIZ_TYPE_LABELS[item.type]}]`
      );
      lines.push(
        `  - 내 선택: ${plainText(item.selectedText)} / 정답: ${plainText(item.correctText)}`
      );
      if (refQuiz?.translation_ko) {
        lines.push(`  - 번역: ${stripRubyMarkup(refQuiz.translation_ko)}`);
      }
      lines.push(`  - 해설: ${stripRubyMarkup(item.explanation_ko)}`);
    }
  }

  lines.push(
    '',
    '## 3. 정답률 기록 동기화',
    buildWeeklyOneLineSyncText({ dateString, title, results })
  );

  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
