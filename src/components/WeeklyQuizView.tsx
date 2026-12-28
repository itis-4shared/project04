import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  QUIZ_TYPE_LABELS,
  type AccuracyLogMap,
  type DayData,
  type JlptLevel,
  type QuizResultItem,
  type SrsStateMap,
  type WeeklyIndex,
  type WeeklyQuizData,
  type WeeklyQuizItem,
  type WeeklyQuizMode,
  type WeeklyQuizResultRecord,
} from '../types/study';
import {
  buildWeeklyNotebookLmMarkdown,
  buildWeeklyOneLineSyncText,
  copyTextToClipboard,
  summarizeByQuizType,
} from '../utils/notebookLm';
import { buildRecentWrongQuiz } from '../utils/recentWrongQuiz';
import { shuffleArray } from '../utils/shuffle';
import { getTodayDateString } from '../utils/storage';
import { RubyText } from './RubyText';
import { SpeakButton } from './SpeakButton';

const BADGES = ['①', '②', '③', '④'];

interface ShuffledOption {
  text: string;
  detail: string;
  isCorrect: boolean;
}

interface ShuffledWeeklyQuestion extends WeeklyQuizItem {
  shuffledOptions: ShuffledOption[];
}

function buildShuffledQuestions(items: WeeklyQuizItem[]): ShuffledWeeklyQuestion[] {
  return items.map((q) => {
    const options: ShuffledOption[] = q.choices.map((text, idx) => ({
      text,
      detail: q.choice_details_ko?.[idx] ?? '',
      isCorrect: idx === q.answer_index,
    }));
    return {
      ...q,
      shuffledOptions: shuffleArray(options),
    };
  });
}

function formatSourceDaysRange(sourceDays: number[]): string {
  if (!sourceDays.length) return '최근 오답·학습 단어';
  const sorted = [...sourceDays].sort((a, b) => a - b);
  return sorted.length === 1
    ? `Day ${sorted[0]}`
    : `Day ${sorted[0]}~${sorted[sorted.length - 1]}`;
}

interface WeeklyQuizViewProps {
  level: JlptLevel;
  weeklyIndex: WeeklyIndex | null;
  weeklyData: WeeklyQuizData | null;
  isLoadingWeek: boolean;
  onSelectWeek: (weekId: string) => void;
  accuracyLog: AccuracyLogMap;
  srsState: SrsStateMap;
  recentDays: DayData[];
  onCompleteWeeklyQuiz: (record: WeeklyQuizResultRecord) => void;
  onGoToStats: () => void;
}

export function WeeklyQuizView({
  level,
  weeklyIndex,
  weeklyData,
  isLoadingWeek,
  onSelectWeek,
  accuracyLog,
  srsState,
  recentDays,
  onCompleteWeeklyQuiz,
  onGoToStats,
}: WeeklyQuizViewProps) {
  const [mode, setMode] = useState<WeeklyQuizMode>(() =>
    weeklyData || (weeklyIndex && weeklyIndex.weeks.length > 0)
      ? 'official'
      : 'recent_wrong'
  );
  const [recentQuizSeed, setRecentQuizSeed] = useState(0);

  const recentWrongData = useMemo(
    () =>
      buildRecentWrongQuiz({
        accuracyLog,
        srsState,
        recentDays,
        maxQuestions: 10,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recentQuizSeed, recentDays]
  );

  const activeData = mode === 'official' ? weeklyData : recentWrongData;

  const [questions, setQuestions] = useState<ShuffledWeeklyQuestion[]>(() =>
    activeData ? buildShuffledQuestions(activeData.quizzes) : []
  );
  const [selectedIndices, setSelectedIndices] = useState<Array<number | null>>(() =>
    activeData ? activeData.quizzes.map(() => null) : []
  );
  const [isGraded, setIsGraded] = useState(false);
  const [warningMsg, setWarningMsg] = useState('');
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [latestMarkdown, setLatestMarkdown] = useState('');
  const [latestSyncText, setLatestSyncText] = useState('');
  const [latestResults, setLatestResults] = useState<QuizResultItem[]>([]);

  useEffect(() => {
    const items = activeData?.quizzes ?? [];
    setQuestions(buildShuffledQuestions(items));
    setSelectedIndices(items.map(() => null));
    setIsGraded(false);
    setWarningMsg('');
    setShowHistoryPanel(false);
    setCopyStatus('');
    setLatestMarkdown('');
    setLatestSyncText('');
    setLatestResults([]);
  }, [mode, activeData]);

  const answeredCount = useMemo(
    () => selectedIndices.filter((v) => v !== null).length,
    [selectedIndices]
  );

  const correctCount = useMemo(() => {
    if (!isGraded) return 0;
    return questions.filter((q, idx) => {
      const picked = selectedIndices[idx];
      return picked !== null && q.shuffledOptions[picked]?.isCorrect;
    }).length;
  }, [isGraded, questions, selectedIndices]);

  const latestTypeRows = useMemo(
    () => summarizeByQuizType(latestResults),
    [latestResults]
  );

  const latestMissedWords = useMemo(
    () => latestResults.filter((item) => !item.isCorrect),
    [latestResults]
  );

  const sortedHistory = useMemo(() => {
    return Object.values(accuracyLog).sort((a, b) => {
      const rateA = a.attempts > 0 ? a.correct / a.attempts : 0;
      const rateB = b.attempts > 0 ? b.correct / b.attempts : 0;
      return rateA - rateB;
    });
  }, [accuracyLog]);

  const sortedWeeks = useMemo(() => {
    return [...(weeklyIndex?.weeks ?? [])].sort((a, b) =>
      b.week_id.localeCompare(a.week_id)
    );
  }, [weeklyIndex]);

  const handleSelectOption = useCallback(
    (qIdx: number, oIdx: number) => {
      if (isGraded) return;
      setWarningMsg('');
      setSelectedIndices((prev) => {
        const next = [...prev];
        next[qIdx] = oIdx;
        return next;
      });
    },
    [isGraded]
  );

  const handleGrade = useCallback(() => {
    if (!activeData || questions.length === 0) return;

    const firstUnanswered = selectedIndices.findIndex((idx) => idx === null);
    if (firstUnanswered !== -1) {
      setWarningMsg(
        `아직 풀지 않은 문항이 있습니다. (Q${questions[firstUnanswered].id}부터 확인해 주세요.)`
      );
      return;
    }

    setWarningMsg('');
    setIsGraded(true);

    const resultItems: QuizResultItem[] = questions.map((q, idx) => {
      const pickedIdx = selectedIndices[idx] as number;
      const picked = q.shuffledOptions[pickedIdx];
      const correctOpt = q.shuffledOptions.find((opt) => opt.isCorrect);
      return {
        quizId: q.id,
        type: q.type,
        targetWord: q.targetWord,
        targetReading: q.targetReading,
        targetMeaning: q.targetMeaning,
        selectedText: picked.text,
        correctText: correctOpt?.text ?? '',
        isCorrect: picked.isCorrect,
        explanation_ko: q.explanation_ko,
      };
    });

    const today = getTodayDateString();
    const score = resultItems.filter((item) => item.isCorrect).length;
    const quizMap = new Map(activeData.quizzes.map((q) => [q.id, q]));

    const markdown = buildWeeklyNotebookLmMarkdown({
      level,
      weekId: activeData.week_id,
      dateString: today,
      sourceDays: activeData.source_days,
      title: activeData.title,
      results: resultItems,
      quizMap,
    });
    const syncLine = buildWeeklyOneLineSyncText({
      dateString: today,
      title: activeData.title,
      results: resultItems,
    });

    setLatestResults(resultItems);
    setLatestMarkdown(markdown);
    setLatestSyncText(syncLine);

    onCompleteWeeklyQuiz({
      weekId: activeData.week_id,
      date: today,
      sourceDays: activeData.source_days,
      mode,
      completedAt: new Date().toISOString(),
      correctCount: score,
      totalCount: resultItems.length,
      items: resultItems,
    });

    setCopyStatus('위 "NotebookLM 학습실 복사" 버튼을 눌러 주간 복습 결과를 복사하세요.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeData, level, mode, onCompleteWeeklyQuiz, questions, selectedIndices]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!latestMarkdown) return;
    const ok = await copyTextToClipboard(latestMarkdown);
    setCopyStatus(
      ok
        ? 'NotebookLM 학습실용 주간 복습 Markdown이 복사되었습니다!'
        : '자동 복사가 차단되었습니다. 아래 동기화 박스를 길게 눌러 복사해 주세요.'
    );
  }, [latestMarkdown]);

  const handleCopySyncLine = useCallback(async () => {
    if (!latestSyncText) return;
    const ok = await copyTextToClipboard(latestSyncText);
    setCopyStatus(
      ok
        ? '한 줄 정답률 동기화 문구가 복사되었습니다!'
        : '자동 복사가 차단되었습니다. 위 박스의 문구를 길게 눌러 복사해 주세요.'
    );
  }, [latestSyncText]);

  const handleRetry = useCallback(() => {
    if (!activeData) return;
    setQuestions(buildShuffledQuestions(activeData.quizzes));
    setSelectedIndices(activeData.quizzes.map(() => null));
    setIsGraded(false);
    setWarningMsg('');
    setShowHistoryPanel(false);
    setCopyStatus('');
    setLatestMarkdown('');
    setLatestSyncText('');
    setLatestResults([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeData]);

  const handleRegenerateRecent = useCallback(() => {
    setRecentQuizSeed((prev) => prev + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scorePct =
    questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;

  return (
    <section aria-label="Weekly Quiz 주간 종합 복습">
      <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-1.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <button
          type="button"
          onClick={() => setMode('official')}
          className={`min-h-[44px] rounded-xl px-2 text-[0.82rem] font-bold transition-colors ${
            mode === 'official'
              ? 'bg-[var(--primary)] text-white'
              : 'bg-transparent text-[var(--text-sub)] hover:bg-[#f1f5f9]'
          }`}
        >
          정규 주간 퀴즈
        </button>
        <button
          type="button"
          onClick={() => {
            setRecentQuizSeed((prev) => prev + 1);
            setMode('recent_wrong');
          }}
          className={`min-h-[44px] rounded-xl px-2 text-[0.82rem] font-bold transition-colors ${
            mode === 'recent_wrong'
              ? 'bg-[var(--primary)] text-white'
              : 'bg-transparent text-[var(--text-sub)] hover:bg-[#f1f5f9]'
          }`}
        >
          내 최근 오답 복습
        </button>
      </div>

      <div className="mb-3.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        {mode === 'official' ? (
          sortedWeeks.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">주간 퀴즈 주차 선택</span>
                  <select
                    value={weeklyData?.week_id ?? sortedWeeks[0].week_id}
                    onChange={(e) => onSelectWeek(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[var(--primary)] bg-[var(--primary-light)] px-3 text-[0.84rem] font-bold text-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
                  >
                    {sortedWeeks.map((week) => (
                      <option key={week.week_id} value={week.week_id}>
                        {week.week_id} ({week.date})
                      </option>
                    ))}
                  </select>
                </label>
                {weeklyData && (
                  <span className="shrink-0 rounded-full bg-[#f1f5f9] px-2.5 py-1 text-[0.74rem] font-bold text-[#334155]">
                    {formatSourceDaysRange(weeklyData.source_days)}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between text-[0.78rem] text-[var(--text-sub)]">
                <span>
                  응답 진행: <strong className="text-[var(--text-main)]">{answeredCount}</strong> /{' '}
                  {questions.length}
                </span>
                <span>5유형 균등 · 선지 셔플</span>
              </div>
            </div>
          ) : (
            <div className="py-2 text-center">
              <p className="m-0 text-[0.86rem] font-bold text-[var(--text-main)] keep-all">
                아직 생성된 일요일 주간 퀴즈가 없습니다.
              </p>
              <button
                type="button"
                onClick={() => {
                  setRecentQuizSeed((prev) => prev + 1);
                  setMode('recent_wrong');
                }}
                className="mt-2.5 min-h-[44px] rounded-xl bg-[var(--primary)] px-4 py-2 text-[0.84rem] font-bold text-white"
              >
                내 최근 오답 복습 바로 시작
              </button>
            </div>
          )
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[0.84rem] font-bold text-[var(--text-main)] keep-all">
                내 최근 오답 집중 복습 ({questions.length}문항)
              </p>
              <p className="m-0 text-[0.75rem] text-[var(--text-sub)] keep-all">
                로컬 오답 · SRS · 최근 7일 학습 단어에서 자동 구성
              </p>
            </div>
            <button
              type="button"
              onClick={handleRegenerateRecent}
              className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-[#f8fafc] px-3 text-[0.78rem] font-bold text-[var(--text-main)] hover:bg-[#f1f5f9]"
            >
              새 문제 구성
            </button>
          </div>
        )}
      </div>

      {isLoadingWeek && mode === 'official' ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-8 text-center text-[0.88rem] text-[var(--text-sub)]">
          주간 퀴즈를 불러오는 중...
        </div>
      ) : !activeData || questions.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-6 text-center text-[0.86rem] text-[var(--text-sub)] keep-all">
          풀 수 있는 문항이 아직 없습니다. 먼저 일일 학습·퀴즈를 진행해 주세요.
        </div>
      ) : (
        <>
          {isGraded && (
            <div
              id="weekly-score-banner"
              className="mb-4 overflow-hidden rounded-2xl bg-[#1e293b] p-4 text-center text-white shadow-[0_4px_12px_rgba(15,23,42,0.12)]"
            >
              <div className="mb-1 text-[1.45rem] font-bold">
                {correctCount} / {questions.length} 정답 ({scorePct}%)
              </div>
              <p className="mt-0 mb-2.5 text-[0.82rem] opacity-90 keep-all">
                {activeData.week_id} · {formatSourceDaysRange(activeData.source_days)} · 누적 통계에 저장되었습니다.
              </p>

              <div className="mb-2.5 grid grid-cols-5 gap-1">
                {latestTypeRows.map((row) => (
                  <div
                    key={row.type}
                    className="rounded-lg bg-white/10 px-1 py-1.5 text-center"
                  >
                    <div className="text-[0.62rem] opacity-80 whitespace-nowrap">
                      {row.label}
                    </div>
                    <div className="text-[0.76rem] font-bold">
                      {row.attempts > 0 ? `${row.correct}/${row.attempts}` : '-'}
                    </div>
                  </div>
                ))}
              </div>

              {latestMissedWords.length > 0 && (
                <div className="mb-2.5 rounded-[10px] bg-red-500/20 px-3 py-2 text-left text-[0.8rem]">
                  <strong className="text-red-200">
                    오답 단어 ({latestMissedWords.length}):
                  </strong>{' '}
                  <span className="wrap-safe">
                    {latestMissedWords
                      .map((item) => `${item.targetWord}(${item.targetReading})`)
                      .join(', ')}
                  </span>
                </div>
              )}

              <div className="rounded-[10px] bg-white/10 p-2.5 text-left text-[0.78rem] leading-[1.5] wrap-safe">
                {latestSyncText}
              </div>

              <div className="mt-2.5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="min-h-[44px] w-full rounded-[10px] bg-[#38bdf8] px-3 py-2.5 text-[0.88rem] font-bold text-[#0f172a] transition-opacity hover:opacity-95"
                >
                  NotebookLM 학습실 복사
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCopySyncLine}
                    className="min-h-[44px] rounded-[10px] border border-white/30 bg-transparent px-2.5 py-2 text-[0.8rem] font-bold text-white"
                  >
                    한 줄 동기화 복사
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHistoryPanel((prev) => !prev)}
                    aria-expanded={showHistoryPanel}
                    className="min-h-[44px] rounded-[10px] border border-white/30 bg-transparent px-2.5 py-2 text-[0.8rem] font-bold text-white"
                  >
                    누적 정답률 {showHistoryPanel ? '숨기기' : '보기'}
                  </button>
                </div>
              </div>

              {copyStatus && (
                <div
                  role="status"
                  className="mt-2 text-[0.78rem] font-medium text-[#86efac] keep-all"
                >
                  {copyStatus}
                </div>
              )}

              {showHistoryPanel && (
                <div className="mt-2.5 max-h-[220px] overflow-y-auto rounded-[10px] bg-white p-2.5 text-left text-[0.8rem] text-[var(--text-main)]">
                  {sortedHistory.map((item) => {
                    const rate =
                      item.attempts > 0
                        ? Math.round((item.correct / item.attempts) * 1000) / 10
                        : 0;
                    return (
                      <div
                        key={item.word}
                        className="flex items-center justify-between gap-2 border-b border-[var(--border)] py-1.5 last:border-b-0"
                      >
                        <span className="min-w-0 flex-1 wrap-safe">
                          <strong>
                            {item.word}({item.reading})
                          </strong>{' '}
                          {item.meaning}
                        </span>
                        <span
                          className={`shrink-0 font-bold ${
                            rate < 80
                              ? 'text-[var(--wrong-text)]'
                              : 'text-[var(--correct-text)]'
                          }`}
                        >
                          {item.correct}/{item.attempts} ({rate.toFixed(1)}%)
                        </span>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={onGoToStats}
                    className="mt-2 min-h-[44px] w-full rounded-lg bg-[var(--primary-light)] text-[0.8rem] font-bold text-[var(--primary)]"
                  >
                    통계 탭에서 자세히 보기
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3.5">
            {questions.map((q, qIdx) => {
              const pickedIdx = selectedIndices[qIdx];
              const pickedOpt = pickedIdx !== null ? q.shuffledOptions[pickedIdx] : null;
              const isQuestionCorrect = Boolean(pickedOpt?.isCorrect);

              return (
                <article
                  key={`${activeData.week_id}-${q.id}`}
                  className="w-full max-w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]"
                >
                  <div className="mb-2.5 flex flex-wrap items-center gap-2">
                    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary)] px-2.5 py-0.5 text-[0.78rem] font-bold text-white">
                      Q{q.id}
                    </span>
                    <span className="rounded-full bg-[var(--primary-light)] px-2.5 py-0.5 text-[0.78rem] font-bold text-[var(--primary)]">
                      {QUIZ_TYPE_LABELS[q.type]}
                    </span>
                  </div>

                  <p className="mt-0 mb-2.5 text-[0.86rem] text-[var(--text-sub)] keep-all">
                    {q.instruction_ko}
                  </p>

                  <div className="mb-3.5 rounded-xl border border-[var(--border)] bg-[#f8fafc] px-3.5 py-3 font-jp-serif text-[1.05rem]">
                    <RubyText text={q.prompt_ruby} showFurigana={true} />
                  </div>

                  <div className="flex w-full flex-col gap-2">
                    {q.shuffledOptions.map((opt, oIdx) => {
                      const isSelected = pickedIdx === oIdx;
                      let stateClass =
                        'border-[var(--border)] bg-white text-[var(--text-main)]';
                      let badgeClass = 'bg-[#f1f5f9] text-[#334155]';

                      if (!isGraded && isSelected) {
                        stateClass =
                          'border-[var(--primary)] bg-[var(--primary-light)] text-[var(--text-main)]';
                        badgeClass = 'bg-[var(--primary)] text-white';
                      } else if (isGraded) {
                        if (opt.isCorrect) {
                          stateClass =
                            'border-[var(--correct-border)] bg-[var(--correct-bg)] text-[var(--correct-text)]';
                          badgeClass = 'bg-[var(--correct-border)] text-white';
                        } else if (isSelected) {
                          stateClass =
                            'border-[var(--wrong-border)] bg-[var(--wrong-bg)] text-[var(--wrong-text)]';
                          badgeClass = 'bg-[var(--wrong-border)] text-white';
                        }
                      }

                      return (
                        <button
                          key={`${q.id}-${oIdx}`}
                          type="button"
                          disabled={isGraded}
                          onClick={() => handleSelectOption(qIdx, oIdx)}
                          className={`flex min-h-[48px] w-full min-w-0 items-start gap-2.5 overflow-hidden rounded-xl border-[1.5px] px-3 py-2.5 text-left text-[0.96rem] transition-colors ${stateClass} ${
                            isGraded ? 'cursor-default' : 'cursor-pointer'
                          }`}
                        >
                          <span
                            className={`mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.82rem] font-bold ${badgeClass}`}
                          >
                            {BADGES[oIdx]}
                          </span>
                          <span className="min-w-0 flex-1">
                            <RubyText text={opt.text} showFurigana={true} />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {isGraded && (
                    <div className="mt-3.5 rounded-xl border border-[var(--border)] bg-[#f8fafc] p-3.5 text-[0.88rem] leading-[1.7]">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div
                          className={`text-[0.92rem] font-bold ${
                            isQuestionCorrect
                              ? 'text-[var(--correct-text)]'
                              : 'text-[var(--wrong-text)]'
                          }`}
                        >
                          {isQuestionCorrect ? '정답입니다!' : '오답입니다.'}
                        </div>
                        <SpeakButton text={q.prompt_ruby} label="지문 듣기" />
                      </div>
                      <div className="mb-2 border-b border-dashed border-[#cbd5e1] pb-2 text-[#334155] keep-all">
                        <strong>번역:</strong>{' '}
                        <RubyText text={q.translation_ko} showFurigana={true} />
                      </div>
                      <div className="mb-2.5 text-[#334155] keep-all">
                        <strong>핵심 해설:</strong>{' '}
                        <RubyText text={q.explanation_ko} showFurigana={true} />
                      </div>
                      {q.shuffledOptions.some((o) => Boolean(o.detail)) && (
                        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                          {q.shuffledOptions.map((opt, oIdx) => (
                            <li
                              key={`${q.id}-exp-${oIdx}`}
                              className={`rounded-lg border px-2.5 py-1.5 keep-all ${
                                opt.isCorrect
                                  ? 'border-[var(--correct-border)] bg-[var(--correct-bg)]'
                                  : 'border-[var(--border)] bg-white'
                              }`}
                            >
                              <strong>
                                {BADGES[oIdx]} {opt.isCorrect ? '[정답]' : '[오답]'}
                              </strong>{' '}
                              <RubyText text={opt.detail} showFurigana={true} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <div className="mt-4 flex flex-col gap-2.5">
            {warningMsg && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--wrong-border)] bg-[var(--wrong-bg)] px-3.5 py-2.5 text-[0.84rem] font-medium text-[var(--wrong-text)] keep-all"
              >
                {warningMsg}
              </div>
            )}
            {!isGraded ? (
              <button
                type="button"
                onClick={handleGrade}
                className="min-h-[48px] w-full rounded-[14px] bg-[var(--primary)] px-4 py-3.5 text-[1rem] font-bold text-white shadow-sm transition-opacity hover:opacity-95"
              >
                채점 및 결과 기록
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRetry}
                className="min-h-[48px] w-full rounded-[14px] bg-[#e2e8f0] px-4 py-3.5 text-[1rem] font-bold text-[var(--text-main)] transition-colors hover:bg-[#cbd5e1]"
              >
                선지 다시 섞어 풀기
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
