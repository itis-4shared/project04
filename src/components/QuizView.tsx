import { useCallback, useMemo, useState } from 'react';
import {
  QUIZ_TYPE_LABELS,
  type AccuracyLogMap,
  type DayData,
  type QuizItem,
  type QuizResultItem,
  type QuizResultRecord,
} from '../types/study';
import { selectDailyQuizSet } from '../utils/dailyQuizSelector';
import { shuffleArray } from '../utils/shuffle';
import { getTodayDateString, loadAccuracyLog } from '../utils/storage';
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
  dayData: DayData;
  accuracyLog: AccuracyLogMap;
  nextDay?: number | null;
  onAdvanceNextDay?: (day: number) => void;
  onCompleteQuiz: (record: QuizResultRecord) => void;
}

export function QuizView({
  dayData,
  accuracyLog,
  nextDay = null,
  onAdvanceNextDay,
  onCompleteQuiz,
}: QuizViewProps) {
  const hasPool = dayData.quizzes.length > 5;
  const [questions, setQuestions] = useState<ShuffledQuizQuestion[]>(() =>
    buildShuffledQuiz(selectDailyQuizSet(dayData, accuracyLog))
  );
  const [seenQuizIds, setSeenQuizIds] = useState<Set<number>>(
    () => new Set(questions.map((q) => q.id))
  );
  const [selectedIndices, setSelectedIndices] = useState<Array<number | null>>(() =>
    questions.map(() => null)
  );
  const [isGraded, setIsGraded] = useState(false);
  const [warningMsg, setWarningMsg] = useState('');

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
        `아직 풀지 않은 문항이 있습니다. (Q${firstUnanswered + 1}부터 확인해 주세요.)`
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [dayData.day, onCompleteQuiz, questions, selectedIndices]);

  const handleRetrySame = useCallback(() => {
    setQuestions((prev) => buildShuffledQuiz(prev));
    setSelectedIndices((prev) => prev.map(() => null));
    setIsGraded(false);
    setWarningMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleNextPoolSet = useCallback(() => {
    const latestLog = loadAccuracyLog();
    const shouldResetSeen = seenQuizIds.size >= dayData.quizzes.length;
    const exclude = shouldResetSeen ? new Set<number>() : seenQuizIds;
    const picked = selectDailyQuizSet(dayData, latestLog, exclude);
    const nextSeen = shouldResetSeen
      ? new Set(picked.map((q) => q.id))
      : new Set([...seenQuizIds, ...picked.map((q) => q.id)]);

    setQuestions(buildShuffledQuiz(picked));
    setSeenQuizIds(nextSeen);
    setSelectedIndices(picked.map(() => null));
    setIsGraded(false);
    setWarningMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [dayData, seenQuizIds]);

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
          className="mb-4 overflow-hidden rounded-2xl bg-[#1e293b] p-5 text-center text-white shadow-[0_4px_12px_rgba(15,23,42,0.12)]"
        >
          <div className="text-[1.5rem] font-bold">
            {correctCount} / {questions.length} 정답 ({scorePct}%)
          </div>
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
                  Q{qIdx + 1}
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
          <>
            {nextDay !== null && onAdvanceNextDay && (
              <button
                type="button"
                onClick={() => onAdvanceNextDay(nextDay)}
                className="min-h-[48px] w-full rounded-[14px] bg-[var(--primary)] px-4 py-3.5 text-[0.98rem] font-bold text-white shadow-sm transition-opacity hover:opacity-95"
              >
                다음 회차 (Day {nextDay}) 학습하기 →
              </button>
            )}
            {hasPool && (
              <button
                type="button"
                onClick={handleNextPoolSet}
                className="min-h-[48px] w-full rounded-[14px] border border-[var(--primary)] bg-[var(--primary-light)] px-4 py-3.5 text-[0.96rem] font-bold text-[var(--primary)] transition-colors hover:bg-[#dbeafe]"
              >
                남은 단어로 새 5문제 풀기
              </button>
            )}
            <button
              type="button"
              onClick={handleRetrySame}
              className="min-h-[48px] w-full rounded-[14px] bg-[#e2e8f0] px-4 py-3.5 text-[0.96rem] font-bold text-[var(--text-main)] transition-colors hover:bg-[#cbd5e1]"
            >
              같은 문제 선지 섞어 다시 풀기
            </button>
          </>
        )}
      </div>
    </section>
  );
}
