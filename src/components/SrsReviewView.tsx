import { useMemo, useState } from 'react';
import type { SrsCardState, SrsRating, SrsStateMap } from '../types/study';
import {
  getLocalToday,
  isCardDue,
  previewNextIntervalLabel,
} from '../utils/srs';
import { RubyText } from './RubyText';
import { SpeakButton } from './SpeakButton';

interface SrsReviewViewProps {
  srsState: SrsStateMap;
  onReviewCard: (word: string, rating: SrsRating) => void;
  onGoToQuiz: () => void;
}

export function SrsReviewView({
  srsState,
  onReviewCard,
  onGoToQuiz,
}: SrsReviewViewProps) {
  const today = getLocalToday();
  const [isRevealed, setIsRevealed] = useState(false);
  const [earlyWordKey, setEarlyWordKey] = useState<string | null>(null);
  const [showAllList, setShowAllList] = useState(false);

  const allCards = useMemo(() => {
    return Object.values(srsState).sort((a, b) => {
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (b.lapses !== a.lapses) return b.lapses - a.lapses;
      return a.word.localeCompare(b.word, 'ja');
    });
  }, [srsState]);

  const dueCards = useMemo(
    () => allCards.filter((card) => isCardDue(card, today)),
    [allCards, today]
  );

  const upcomingCount = allCards.length - dueCards.length;

  const activeCard: SrsCardState | null = useMemo(() => {
    if (earlyWordKey && srsState[earlyWordKey]) {
      return srsState[earlyWordKey];
    }
    return dueCards[0] ?? null;
  }, [dueCards, earlyWordKey, srsState]);

  const handleRate = (word: string, rating: SrsRating) => {
    onReviewCard(word, rating);
    setIsRevealed(false);
    if (earlyWordKey === word && rating !== 'again') {
      setEarlyWordKey(null);
    }
  };

  const handlePickCard = (word: string) => {
    setEarlyWordKey(word);
    setIsRevealed(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <section aria-label="SRS 간격 반복 복습">
      <div className="mb-3.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="m-0 text-[0.98rem] font-bold text-[var(--text-main)]">
            SRS 간격 반복 복습
          </h2>
          <span className="rounded-full bg-[var(--primary-light)] px-2.5 py-0.5 text-[0.76rem] font-bold text-[var(--primary)]">
            총 {allCards.length}개 등록
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-[#fecaca] bg-[var(--wrong-bg)] px-2 py-2.5">
            <div className="text-[0.72rem] text-[var(--wrong-text)]">오늘 복습</div>
            <div className="text-[1.15rem] font-bold text-[var(--wrong-text)]">
              {dueCards.length}
            </div>
          </div>
          <div className="rounded-xl border border-[#bfdbfe] bg-[var(--primary-light)] px-2 py-2.5">
            <div className="text-[0.72rem] text-[var(--primary)]">예정됨</div>
            <div className="text-[1.15rem] font-bold text-[var(--primary)]">
              {upcomingCount}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] px-2 py-2.5">
            <div className="text-[0.72rem] text-[var(--text-sub)]">누적 오답</div>
            <div className="text-[1.15rem] font-bold text-[var(--text-main)]">
              {allCards.reduce((sum, c) => sum + c.lapses, 0)}
            </div>
          </div>
        </div>
      </div>

      {activeCard ? (
        <div className="mb-4 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-[var(--primary)] px-2.5 py-0.5 text-[0.74rem] font-bold text-white">
                {isCardDue(activeCard, today) ? '오늘 복습' : '미리 복습'}
              </span>
              <span className="rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[0.74rem] font-medium text-[#475569]">
                반복 {activeCard.repetitions}회 · 오답 {activeCard.lapses}회
              </span>
            </div>
            <SpeakButton text={activeCard.word} label="발음 듣기" />
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[#f8fafc] px-4 py-7 text-center">
            <div className="text-[2.1rem] font-bold tracking-wider text-[var(--text-main)]">
              {activeCard.ruby ? (
                <RubyText text={activeCard.ruby} showFurigana={isRevealed} />
              ) : (
                <span>{activeCard.word}</span>
              )}
            </div>
            <p className="mt-2 mb-0 text-[0.8rem] text-[var(--text-sub)] keep-all">
              {isRevealed
                ? activeCard.reading !== activeCard.word
                  ? `${activeCard.reading} · ${activeCard.meaning}`
                  : activeCard.meaning
                : '읽기와 뜻을 떠올린 뒤 아래 버튼을 눌러 확인하세요.'}
            </p>
          </div>

          {!isRevealed ? (
            <button
              type="button"
              onClick={() => setIsRevealed(true)}
              className="mt-3.5 min-h-[48px] w-full rounded-[14px] bg-[var(--primary)] px-4 py-3 text-[0.96rem] font-bold text-white shadow-sm transition-opacity hover:opacity-95"
            >
              정답 및 해설 보기
            </button>
          ) : (
            <div className="mt-3.5">
              <div className="rounded-xl border border-[#dbeafe] bg-[#eff6ff]/70 p-3.5">
                <div className="text-[0.96rem] font-bold text-[var(--text-main)]">
                  {activeCard.word}
                  {activeCard.reading !== activeCard.word ? ` (${activeCard.reading})` : ''} —{' '}
                  {activeCard.meaning}
                </div>
                {activeCard.shinjitaiNote && (
                  <p className="mt-2 mb-0 text-[0.82rem] leading-[1.6] text-[#334155] keep-all">
                    {activeCard.shinjitaiNote}
                  </p>
                )}
                {activeCard.exampleJpRuby && (
                  <div className="mt-2.5 border-t border-dashed border-[#bfdbfe] pt-2.5">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[0.74rem] font-bold text-[var(--primary)]">
                        예문
                      </span>
                      <SpeakButton text={activeCard.exampleJpRuby} label="예문" />
                    </div>
                    <RubyText
                      as="p"
                      text={activeCard.exampleJpRuby}
                      showFurigana={true}
                      className="m-0 font-jp-serif text-[0.98rem] text-[var(--text-main)]"
                    />
                    {activeCard.exampleKo && (
                      <p className="mt-1 mb-0 text-[0.8rem] text-[#475569] keep-all">
                        {activeCard.exampleKo}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleRate(activeCard.word, 'again')}
                  className="flex min-h-[52px] flex-col items-center justify-center rounded-xl border border-[var(--wrong-border)] bg-[var(--wrong-bg)] px-2 py-2 text-[var(--wrong-text)]"
                >
                  <span className="text-[0.9rem] font-bold">다시</span>
                  <span className="text-[0.7rem] opacity-90">
                    {previewNextIntervalLabel(activeCard, 'again', today)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRate(activeCard.word, 'good')}
                  className="flex min-h-[52px] flex-col items-center justify-center rounded-xl border border-[var(--primary)] bg-[var(--primary-light)] px-2 py-2 text-[var(--primary)]"
                >
                  <span className="text-[0.9rem] font-bold">보통</span>
                  <span className="text-[0.7rem] opacity-90">
                    {previewNextIntervalLabel(activeCard, 'good', today)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRate(activeCard.word, 'easy')}
                  className="flex min-h-[52px] flex-col items-center justify-center rounded-xl border border-[var(--correct-border)] bg-[var(--correct-bg)] px-2 py-2 text-[var(--correct-text)]"
                >
                  <span className="text-[0.9rem] font-bold">쉬움</span>
                  <span className="text-[0.7rem] opacity-90">
                    {previewNextIntervalLabel(activeCard, 'easy', today)}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mb-4 rounded-2xl border border-[#bbf7d0] bg-[var(--correct-bg)] p-5 text-center">
          <p className="m-0 text-[0.98rem] font-bold text-[var(--correct-text)] keep-all">
            오늘 예정된 SRS 복습을 모두 마쳤습니다!
          </p>
          <p className="mt-1 mb-3 text-[0.82rem] text-[#047857] keep-all">
            {allCards.length > 0
              ? '아래 목록에서 예정된 카드를 미리 복습하거나 퀴즈를 풀어 보세요.'
              : '퀴즈에서 틀리거나 단어 탭에서 추가한 단어가 자동으로 SRS에 등록됩니다.'}
          </p>
          <button
            type="button"
            onClick={onGoToQuiz}
            className="min-h-[44px] rounded-xl bg-[var(--primary)] px-4 py-2 text-[0.86rem] font-bold text-white"
          >
            실전 퀴즈 풀러 가기
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <button
          type="button"
          onClick={() => setShowAllList((prev) => !prev)}
          aria-expanded={showAllList}
          className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-[0.9rem] font-bold text-[var(--text-main)]"
        >
          <span>등록된 SRS 단어 목록 ({allCards.length})</span>
          <span className="text-[0.78rem] text-[var(--text-sub)]">
            {showAllList ? '접기' : '펼치기'}
          </span>
        </button>

        {showAllList && (
          <div className="mt-2 flex flex-col gap-2">
            {allCards.length === 0 ? (
              <p className="m-0 py-3 text-center text-[0.84rem] text-[var(--text-sub)]">
                아직 등록된 SRS 단어가 없습니다.
              </p>
            ) : (
              allCards.map((card) => {
                const due = isCardDue(card, today);
                return (
                  <div
                    key={card.word}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[#f8fafc] px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="text-[0.96rem] font-bold text-[var(--text-main)]">
                          {card.word}
                        </span>
                        {card.reading !== card.word && (
                          <span className="text-[0.78rem] text-[var(--text-sub)]">
                            ({card.reading})
                          </span>
                        )}
                        <span className="text-[0.82rem] text-[#334155] keep-all">
                          {card.meaning}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[0.72rem] text-[var(--text-sub)]">
                        다음 복습:{' '}
                        <strong
                          className={
                            due ? 'text-[var(--wrong-text)]' : 'text-[var(--primary)]'
                          }
                        >
                          {due ? '오늘' : card.dueDate}
                        </strong>{' '}
                        · 간격 {card.intervalDays}일 · 반복 {card.repetitions}회
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handlePickCard(card.word)}
                      className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-white px-3 text-[0.78rem] font-bold text-[var(--text-main)] hover:bg-[#f1f5f9]"
                    >
                      지금 복습
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </section>
  );
}
