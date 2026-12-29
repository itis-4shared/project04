import { useMemo, useRef, useState } from 'react';
import {
  QUIZ_TYPES,
  QUIZ_TYPE_SHORT_LABELS,
  type AccuracyLogMap,
  type JlptLevel,
  type QuizResultRecord,
  type TypeAccuracyMap,
} from '../types/study';
import {
  exportAllDataJson,
  getTodayDateString,
  importAllDataJson,
} from '../utils/storage';
import { RubyText } from './RubyText';

interface ReviewStatsViewProps {
  username: string;
  level: JlptLevel;
  accuracyLog: AccuracyLogMap;
  typeAccuracy: TypeAccuracyMap;
  latestResult: QuizResultRecord | null;
  onDataImported: () => void;
}

type StatsFilter = 'wrong' | 'all';

export function ReviewStatsView({
  username,
  level,
  accuracyLog,
  typeAccuracy,
  latestResult,
  onDataImported,
}: ReviewStatsViewProps) {
  const [filter, setFilter] = useState<StatsFilter>('wrong');
  const [backupStatus, setBackupStatus] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const entries = useMemo(() => {
    return Object.values(accuracyLog)
      .map((entry) => ({
        ...entry,
        rate: entry.attempts > 0 ? (entry.correct / entry.attempts) * 100 : -1,
      }))
      .sort((a, b) => {
        const aTested = a.attempts > 0;
        const bTested = b.attempts > 0;
        if (aTested !== bTested) return aTested ? -1 : 1;
        if (aTested && bTested) {
          if (a.rate !== b.rate) return a.rate - b.rate;
          if (b.wrong !== a.wrong) return b.wrong - a.wrong;
        }
        return a.word.localeCompare(b.word, 'ja');
      });
  }, [accuracyLog]);

  const totals = useMemo(() => {
    return entries.reduce(
      (acc, cur) => {
        acc.attempts += cur.attempts;
        acc.correct += cur.correct;
        acc.wrong += cur.wrong;
        return acc;
      },
      { attempts: 0, correct: 0, wrong: 0 }
    );
  }, [entries]);

  const totalRate =
    totals.attempts > 0
      ? ((totals.correct / totals.attempts) * 100).toFixed(1)
      : '0.0';

  const wrongEntries = useMemo(
    () => entries.filter((entry) => entry.wrong > 0),
    [entries]
  );

  const visibleEntries = filter === 'wrong' ? wrongEntries : entries;
  const recentMissed = useMemo(
    () => latestResult?.items.filter((item) => !item.isCorrect) ?? [],
    [latestResult]
  );

  const handleExportJson = () => {
    try {
      const json = exportAllDataJson();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const fileName = `jlpt-${level.toLowerCase()}-${username}-backup-${getTodayDateString()}.json`;
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      setBackupStatus({
        kind: 'success',
        text: `백업 파일(${fileName})을 내보냈습니다.`,
      });
    } catch {
      setBackupStatus({
        kind: 'error',
        text: '백업 파일 생성 중 오류가 발생했습니다.',
      });
    }
  };

  const handleTriggerImport = () => {
    setBackupStatus(null);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const summary = importAllDataJson(text);
      onDataImported();
      setBackupStatus({
        kind: 'success',
        text: `복원 완료! (정답률 ${summary.accuracyCount}단어, SRS ${summary.srsCount}개, 퀴즈 이력 ${summary.historyCount}건)`,
      });
    } catch (err) {
      setBackupStatus({
        kind: 'error',
        text:
          err instanceof Error
            ? `불러오기 실패: ${err.message}`
            : '올바른 JSON 백업 파일이 아닙니다.',
      });
    }
  };

  return (
    <section aria-label="오답 모아보기 및 누적 정답률">
      <div className="mb-3.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="m-0 text-[0.98rem] font-bold text-[var(--text-main)]">
            누적 학습 지표 요약
          </h2>
          <span className="rounded-full bg-[var(--primary-light)] px-2.5 py-0.5 text-[0.76rem] font-bold text-[var(--primary)]">
            총 {entries.length}단어
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] px-1 py-2.5">
            <div className="text-[0.72rem] text-[var(--text-sub)]">시도</div>
            <div className="text-[1.1rem] font-bold text-[var(--text-main)]">
              {totals.attempts}
            </div>
          </div>
          <div className="rounded-xl border border-[#bbf7d0] bg-[var(--correct-bg)] px-1 py-2.5">
            <div className="text-[0.72rem] text-[var(--correct-text)]">정답</div>
            <div className="text-[1.1rem] font-bold text-[var(--correct-text)]">
              {totals.correct}
            </div>
          </div>
          <div className="rounded-xl border border-[#fecaca] bg-[var(--wrong-bg)] px-1 py-2.5">
            <div className="text-[0.72rem] text-[var(--wrong-text)]">오답</div>
            <div className="text-[1.1rem] font-bold text-[var(--wrong-text)]">
              {totals.wrong}
            </div>
          </div>
          <div className="rounded-xl border border-[#bfdbfe] bg-[var(--primary-light)] px-1 py-2.5">
            <div className="text-[0.72rem] text-[var(--primary)]">정답률</div>
            <div className="text-[1.05rem] font-bold text-[var(--primary)]">
              {totalRate}%
            </div>
          </div>
        </div>
      </div>

      <div className="mb-3.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="m-0 text-[0.94rem] font-bold text-[var(--text-main)]">
            5대 유형별 누적 정답률
          </h2>
          <span className="text-[0.72rem] text-[var(--text-sub)]">
            일일·주간 퀴즈 통합
          </span>
        </div>
        <div className="flex flex-col gap-2.5">
          {QUIZ_TYPES.map((type) => {
            const stat = typeAccuracy[type];
            const pct =
              stat.attempts > 0 ? (stat.correct / stat.attempts) * 100 : 0;
            const barColor =
              stat.attempts === 0
                ? 'bg-[#cbd5e1]'
                : pct < 70
                  ? 'bg-[#ef4444]'
                  : pct < 90
                    ? 'bg-[#f59e0b]'
                    : 'bg-[#10b981]';
            return (
              <div key={type}>
                <div className="mb-1 flex items-center justify-between text-[0.8rem]">
                  <span className="font-bold text-[var(--text-main)]">
                    {QUIZ_TYPE_SHORT_LABELS[type]}
                  </span>
                  <span className="text-[var(--text-sub)]">
                    {stat.attempts > 0
                      ? `${stat.correct}/${stat.attempts} (${pct.toFixed(1)}%)`
                      : '미응시'}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${stat.attempts > 0 ? pct : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {recentMissed.length > 0 && latestResult && (
        <div className="mb-3.5 rounded-2xl border border-[#fecaca] bg-[var(--wrong-bg)] p-4">
          <h3 className="m-0 mb-2 text-[0.9rem] font-bold text-[var(--wrong-text)]">
            최근 회차 오답 바로보기 (Day {latestResult.day} · {latestResult.date})
          </h3>
          <div className="flex flex-col gap-2">
            {recentMissed.map((item) => (
              <div
                key={`recent-${item.quizId}`}
                className="rounded-xl border border-[#fecaca] bg-white p-3 text-[0.84rem]"
              >
                <div className="font-bold text-[var(--text-main)]">
                  {item.targetWord}
                  {item.targetReading !== item.targetWord ? ` (${item.targetReading})` : ''} —{' '}
                  {item.targetMeaning}
                </div>
                <div className="mt-1 text-[#475569] keep-all">
                  <RubyText text={item.explanation_ko} showFurigana={true} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-1.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <button
          type="button"
          onClick={() => setFilter('wrong')}
          className={`min-h-[44px] rounded-xl text-[0.84rem] font-bold transition-colors ${
            filter === 'wrong'
              ? 'bg-[var(--wrong-text)] text-white'
              : 'bg-transparent text-[var(--text-sub)] hover:bg-[#f1f5f9]'
          }`}
        >
          오답 모아보기 ({wrongEntries.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`min-h-[44px] rounded-xl text-[0.84rem] font-bold transition-colors ${
            filter === 'all'
              ? 'bg-[var(--primary)] text-white'
              : 'bg-transparent text-[var(--text-sub)] hover:bg-[#f1f5f9]'
          }`}
        >
          전체 누적 ({entries.length})
        </button>
      </div>

      <div className="flex flex-col gap-2.5">
        {visibleEntries.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-6 text-center text-[0.88rem] text-[var(--text-sub)] keep-all">
            {filter === 'wrong'
              ? '현재 오답 기록이 있는 단어가 없습니다. 완벽해요!'
              : '아직 누적 정답률 기록이 없습니다.'}
          </div>
        ) : (
          visibleEntries.map((item) => {
            const isTested = item.attempts > 0;
            const rateLabel = isTested ? `${item.rate.toFixed(1)}%` : '학습 완료';
            const badgeStyle = !isTested
              ? 'border-[var(--border)] bg-[#f8fafc] text-[var(--text-sub)]'
              : item.rate < 80
                ? 'border-[#fecaca] bg-[var(--wrong-bg)] text-[var(--wrong-text)]'
                : item.rate < 100
                  ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                  : 'border-[#bbf7d0] bg-[var(--correct-bg)] text-[var(--correct-text)]';

            return (
              <article
                key={item.word}
                className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-1.5">
                      <span className="text-[1.06rem] font-bold text-[var(--text-main)]">
                        {item.word}
                      </span>
                      {item.reading !== item.word && (
                        <span className="text-[0.82rem] text-[var(--text-sub)]">
                          ({item.reading})
                        </span>
                      )}
                      <span className="text-[0.9rem] font-medium text-[#334155] keep-all">
                        {item.meaning}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[0.76rem] font-bold ${badgeStyle}`}
                  >
                    {rateLabel}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[0.78rem] text-[var(--text-sub)]">
                  <span>
                    {isTested ? (
                      <>
                        정답 <strong className="text-[var(--correct-text)]">{item.correct}</strong> /
                        시도 <strong>{item.attempts}</strong> (오답{' '}
                        <strong className="text-[var(--wrong-text)]">{item.wrong}</strong>)
                      </>
                    ) : (
                      <span>미응시 · 남은 단어로 새 5문제에서 점검 가능</span>
                    )}
                  </span>
                  <span>최근: {item.lastDate}</span>
                </div>

                {(item.note || item.wrong > 0) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {item.wrong > 0 && item.rate < 80 && (
                      <span className="inline-flex items-center rounded-md bg-[var(--wrong-bg)] px-2 py-0.5 text-[0.72rem] font-bold text-[var(--wrong-text)]">
                        지속 복습 권장
                      </span>
                    )}
                    {item.note && (
                      <span className="text-[0.75rem] text-[var(--text-sub)] keep-all">
                        {item.note}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <h3 className="m-0 text-[0.92rem] font-bold text-[var(--text-main)]">
          학습 기록 백업 · 복원 (JSON)
        </h3>
        <p className="mt-1 mb-3 text-[0.78rem] text-[var(--text-sub)] keep-all">
          정답률, SRS 복습 상태, 퀴즈 이력을 JSON 파일로 안전하게 보관하거나 다른 기기로 옮길 수 있습니다.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="min-h-[44px] rounded-xl bg-[var(--primary)] px-3 py-2.5 text-[0.84rem] font-bold text-white transition-opacity hover:opacity-95"
          >
            JSON 내보내기
          </button>
          <button
            type="button"
            onClick={handleTriggerImport}
            className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[#f8fafc] px-3 py-2.5 text-[0.84rem] font-bold text-[var(--text-main)] hover:bg-[#f1f5f9]"
          >
            JSON 불러오기
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleFileChange}
          className="hidden"
          aria-label="백업 JSON 파일 선택"
        />

        {backupStatus && (
          <div
            role="status"
            className={`mt-2.5 rounded-xl border px-3 py-2 text-[0.8rem] font-medium keep-all ${
              backupStatus.kind === 'success'
                ? 'border-[var(--correct-border)] bg-[var(--correct-bg)] text-[var(--correct-text)]'
                : 'border-[var(--wrong-border)] bg-[var(--wrong-bg)] text-[var(--wrong-text)]'
            }`}
          >
            {backupStatus.text}
          </div>
        )}
      </div>
    </section>
  );
}
