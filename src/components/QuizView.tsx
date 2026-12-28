import { useCallback, useMemo, useState } from 'react';
import {
  QUIZ_TYPE_LABELS,
  type AccuracyLogMap,
  type DayData,
  type JlptLevel,
  type QuizItem,
  type QuizResultItem,
  type QuizResultRecord,
} from '../types/study';
import {
  buildNotebookLmMarkdown,
  buildOneLineSyncText,
  copyTextToClipboard,
} from '../utils/notebookLm';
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

interface ShuffledQuizQuestion extends QuizItem {
  shuffledOptions: ShuffledOption[];
}

function buildShuffledQuiz(quizzes: QuizItem[]): ShuffledQuizQuestion[] {
  return quizzes.map((q) => {
    const options: ShuffledOption[] = q.choices.map((text, idx) => ({
      text,
      detail: q.choice_details_ko[idx] ?? '',
      isCorrect: idx === q.answer_index,
    }));
    return {
      ...q,
      shuffledOptions: shuffleArray(options),
    };
  });
}

interface QuizViewProps {
  level: JlptLevel;
  dayData: DayData;
  accuracyLog: AccuracyLogMap;
  onCompleteQuiz: (record: QuizResultRecord) => void;
  onGoToStats: () => void;
}

export function QuizView({
  level,
  dayData,
  accuracyLog,
  onCompleteQuiz,
  onGoToStats,
}: QuizViewProps) {
  const [questions, setQuestions] = useState<ShuffledQuizQuestion[]>(() =>
    buildShuffledQuiz(dayData.quizzes)
  );
  const [selectedIndices, setSelectedIndices] = useState<Array<number | null>>(() =>
    dayData.quizzes.map(() => null)
  );
  const [isGraded, setIsGraded] = useState(false);
  const [warningMsg, setWarningMsg] = useState('');
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [latestMarkdown, setLatestMarkdown] = useState('');
  const [latestSyncText, setLatestSyncText] = useState('');
  const [latestMissedWords, setLatestMissedWords] = useState<QuizResultItem[]>([]);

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

  const sortedHistory = useMemo(() => {
    return Object.values(accuracyLog).sort((a, b) => {
      const rateA = a.attempts > 0 ? a.correct / a.attempts : 0;
      const rateB = b.attempts > 0 ? b.correct / b.attempts : 0;
      return rateA - rateB;
    });
  }, [accuracyLog]);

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
    const missed = resultItems.filter((item) => !item.isCorrect);

    const markdown = buildNotebookLmMarkdown(dayData, resultItems, today, level);
    const syncLine = buildOneLineSyncText(dayData, resultItems, today);
    setLatestMarkdown(markdown);
    setLatestSyncText(syncLine);
    setLatestMissedWords(missed);

    const record: QuizResultRecord = {
      day: dayData.day,
      date: today,
      completedAt: new Date().toISOString(),
      correctCount: score,
      totalCount: resultItems.length,
      missedWordIds: questions
        .filter((_, idx) => !resultItems[idx].isCorrect)
        .map((q) => q.word_id),
      items: resultItems,
    };

    onCompleteQuiz(record);
    setCopyStatus('위 "NotebookLM 학습실 복사" 버튼을 눌러 학습 결과를 복사하세요.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [dayData, level, onCompleteQuiz, questions, selectedIndices]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!latestMarkdown) return;
    const ok = await copyTextToClipboard(latestMarkdown);
    setCopyStatus(
      ok
        ? 'NotebookLM 학습실용 Markdown이 클립보드에 복사되었습니다!'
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
    setQuestions(buildShuffledQuiz(dayData.quizzes));
    setSelectedIndices(dayData.quizzes.map(() => null));
    setIsGraded(false);
    setWarningMsg('');
    setShowHistoryPanel(false);
    setCopyStatus('');
    setLatestMarkdown('');
    setLatestSyncText('');
    setLatestMissedWords([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [dayData.quizzes]);

  const scorePct =
    questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;

  return (
    <section aria-label="실전 5유형 퀴즈">
      {!isGraded && (
        <div className="mb-3.5 flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-3 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
          <span className="text-[0.84rem] font-bold text-[var(--text-main)]">
            응답 진행: {answeredCount} / {questions.length}
          </span>
          <span className="text-[0.78rem] text-[var(--text-sub)]">
            선지 순서 자동 셔플됨
          </span>
        </div>
      )}

      {isGraded && (
        <div
          id="score-banner"
          className="mb-4 overflow-hidden rounded-2xl bg-[#1e293b] p-4 text-center text-white shadow-[0_4px_12px_rgba(15,23,42,0.12)]"
        >
          <div className="mb-1 text-[1.5rem] font-bold">
            {correctCount} / {questions.length} 정답 ({scorePct}%)
          </div>
          <p className="mt-0 mb-2.5 text-[0.85rem] opacity-90">
            로컬 정답률 기록에 자동 저장되었습니다. 아래로 내려가며 복기해 보세요.
          </p>

          {latestMissedWords.length > 0 && (
            <div className="mb-2.5 rounded-[10px] bg-red-500/20 px-3 py-2 text-left text-[0.8rem]">
              <strong className="text-red-200">오답 단어 ({latestMissedWords.length}):</strong>{' '}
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
            <div role="status" className="mt-2 text-[0.78rem] font-medium text-[#86efac] wrap-safe">
              {copyStatus}
            </div>
          )}

          {showHistoryPanel && (
            <div className="mt-2.5 max-h-[220px] overflow-y-auto rounded-[10px] bg-white p-2.5 text-left text-[0.8rem] text-[var(--text-main)]">
              {sortedHistory.length === 0 ? (
                <div>아직 누적 기록이 없습니다.</div>
              ) : (
                sortedHistory.map((item) => {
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
                          rate < 80 ? 'text-[var(--wrong-text)]' : 'text-[var(--correct-text)]'
                        }`}
                      >
                        {item.correct}/{item.attempts} ({rate.toFixed(1)}%)
                      </span>
                    </div>
                  );
                })
              )}
              <button
                type="button"
                onClick={onGoToStats}
                className="mt-2 min-h-[44px] w-full rounded-lg bg-[var(--primary-light)] text-[0.8rem] font-bold text-[var(--primary)]"
              >
                오답·정답률 탭에서 자세히 보기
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
              key={q.id}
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

              <p className="mt-0 mb-2.5 text-[0.86rem] text-[var(--text-sub)] wrap-safe">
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
                  <div className="mb-2 border-b border-dashed border-[#cbd5e1] pb-2 text-[#334155] wrap-safe">
                    <strong>번역:</strong>{' '}
                    <RubyText text={q.translation_ko} showFurigana={true} />
                  </div>
                  <div className="mb-2.5 text-[#334155] wrap-safe">
                    <strong>핵심 해설:</strong>{' '}
                    <RubyText text={q.explanation_ko} showFurigana={true} />
                  </div>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {q.shuffledOptions.map((opt, oIdx) => (
                      <li
                        key={`${q.id}-exp-${oIdx}`}
                        className={`rounded-lg border px-2.5 py-1.5 wrap-safe ${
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
            className="rounded-xl border border-[var(--wrong-border)] bg-[var(--wrong-bg)] px-3.5 py-2.5 text-[0.84rem] font-medium text-[var(--wrong-text)] wrap-safe"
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
    </section>
  );
}
