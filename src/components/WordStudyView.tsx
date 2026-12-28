import type { KanjiFormation, SrsStateMap, WordItem } from '../types/study';
import { RubyText } from './RubyText';
import { SpeakButton } from './SpeakButton';

const FORMATION_BADGE_STYLES: Record<KanjiFormation, string> = {
  형성자: 'border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]',
  회의자: 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]',
  상형자: 'border-[#fed7aa] bg-[#fff7ed] text-[#c2410c]',
  지사자: 'border-[#ddd6fe] bg-[#f5f3ff] text-[#6d28d9]',
};

interface WordStudyViewProps {
  words: WordItem[];
  showFurigana: boolean;
  onToggleFurigana: () => void;
  checkedWordIds: string[];
  onToggleChecked: (wordId: string) => void;
  srsState: SrsStateMap;
  onAddToSrs: (word: WordItem) => void;
  onStartQuiz: () => void;
}

export function WordStudyView({
  words,
  showFurigana,
  onToggleFurigana,
  checkedWordIds,
  onToggleChecked,
  srsState,
  onAddToSrs,
  onStartQuiz,
}: WordStudyViewProps) {
  const checkedSet = new Set(checkedWordIds);
  const completedCount = words.filter((w) => checkedSet.has(w.id)).length;
  const progressPct = words.length > 0 ? Math.round((completedCount / words.length) * 100) : 0;

  return (
    <section aria-label="오늘의 10단어 학습">
      <div className="mb-3.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="m-0 text-[0.84rem] font-bold text-[var(--text-main)]">
              학습 진행률 {completedCount} / {words.length}
            </p>
            <p className="m-0 text-[0.76rem] text-[var(--text-sub)] keep-all">
              체크하며 외우고 하단 퀴즈로 점검하세요.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleFurigana}
            aria-pressed={showFurigana}
            className={`min-h-[44px] shrink-0 rounded-xl border px-3.5 text-[0.82rem] font-bold transition-colors ${
              showFurigana
                ? 'border-[var(--primary)] bg-[var(--primary-light)] text-[var(--primary)]'
                : 'border-[var(--border)] bg-[#f8fafc] text-[var(--text-sub)]'
            }`}
          >
            후리가나 {showFurigana ? 'ON' : 'OFF'}
          </button>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
          <div
            className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3.5">
        {words.map((word, index) => {
          const isChecked = checkedSet.has(word.id);
          const isInSrs = Boolean(srsState[word.kanji]);

          return (
            <article
              key={word.id}
              className={`rounded-2xl border bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)] transition-colors ${
                isChecked ? 'border-[#86efac]' : 'border-[var(--border)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span className="mt-2 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] px-2 text-[0.74rem] font-bold text-white">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[1.6rem] font-bold tracking-wide text-[var(--text-main)]">
                      <RubyText text={word.ruby} showFurigana={showFurigana} />
                    </div>
                    <p className="mt-0.5 mb-0 text-[0.98rem] font-bold text-[var(--text-main)] keep-all">
                      {word.meaning_ko}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleChecked(word.id)}
                  aria-label={
                    isChecked ? `${word.kanji} 학습 완료 해제` : `${word.kanji} 학습 완료 체크`
                  }
                  aria-pressed={isChecked}
                  className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border text-[0.82rem] font-bold transition-colors ${
                    isChecked
                      ? 'border-[var(--correct-border)] bg-[var(--correct-bg)] text-[var(--correct-text)]'
                      : 'border-[var(--border)] bg-[#f8fafc] text-[var(--text-sub)] hover:bg-[#f1f5f9]'
                  }`}
                >
                  {isChecked ? '완료' : '체크'}
                </button>
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <SpeakButton text={word.kanji} label="발음" />
                <button
                  type="button"
                  onClick={() => onAddToSrs(word)}
                  className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-3 text-[0.78rem] font-bold transition-colors ${
                    isInSrs
                      ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                      : 'border-[var(--border)] bg-[#f8fafc] text-[#334155] hover:bg-[#f1f5f9]'
                  }`}
                >
                  {isInSrs ? 'SRS 복습 대기' : 'SRS 추가'}
                </button>
              </div>

              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[#f8fafc] p-3">
                <p className="m-0 mb-1 text-[0.74rem] font-bold text-[var(--text-sub)]">
                  신자체 · 한자 구성 원리
                </p>
                <p className="m-0 text-[0.84rem] leading-[1.65] text-[#334155] keep-all">
                  {word.shinjitai_note}
                </p>

                {word.kanji_details && word.kanji_details.length > 0 && (
                  <div className="mt-2.5 flex flex-col gap-2">
                    {word.kanji_details.map((detail) => (
                      <div
                        key={`${word.id}-${detail.char}`}
                        className="flex min-w-0 items-start gap-2.5 rounded-xl border border-[var(--border)] bg-white p-2.5"
                      >
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[#f8fafc] font-jp-serif text-[1.45rem] font-bold leading-none text-[var(--text-main)]">
                          {detail.char}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[0.84rem] font-bold text-[var(--text-main)]">
                              {detail.hun_eum}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.68rem] font-bold ${
                                FORMATION_BADGE_STYLES[detail.formation]
                              }`}
                            >
                              {detail.formation}
                            </span>
                            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[#f1f5f9] px-2 py-0.5 text-[0.68rem] font-medium text-[#334155]">
                              부수: {detail.radical}
                            </span>
                            {detail.shinjitai && (
                              <span className="inline-flex items-center rounded-full border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[0.68rem] font-bold text-[#92400e]">
                                {detail.shinjitai}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 mb-0 text-[0.8rem] leading-[1.55] text-[#475569] keep-all">
                            {detail.breakdown}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-2.5 rounded-xl border border-[#dbeafe] bg-[#eff6ff]/70 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <p className="m-0 text-[0.74rem] font-bold text-[var(--primary)]">
                    실전 예문
                  </p>
                  <SpeakButton text={word.example.jp_ruby} label="예문" />
                </div>
                <RubyText
                  as="p"
                  text={word.example.jp_ruby}
                  showFurigana={showFurigana}
                  className="m-0 font-jp-serif text-[1.02rem] font-medium text-[var(--text-main)]"
                />
                <p className="mt-1.5 mb-0 text-[0.83rem] leading-[1.55] text-[#475569] keep-all">
                  {word.example.ko}
                </p>
              </div>
            </article>
          );
        })}
      </div>

      <div className="mt-5">
        <button
          type="button"
          onClick={onStartQuiz}
          className="min-h-[48px] w-full rounded-[14px] bg-[var(--primary)] px-4 py-3.5 text-[0.98rem] font-bold text-white shadow-sm transition-opacity hover:opacity-95 active:opacity-90"
        >
          실전 퀴즈 풀기 (5유형 {words.length}문항)
        </button>
      </div>
    </section>
  );
}
