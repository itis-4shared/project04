import type { DayIndexEntry, JlptLevel } from '../types/study';

interface HeaderProps {
  username: string;
  isAdmin?: boolean;
  level: JlptLevel;
  day: number;
  date: string;
  theme: string;
  availableDays: DayIndexEntry[];
  onSelectDay: (day: number) => void;
  onOpenLevelPicker: () => void;
  onOpenAdmin?: () => void;
  onLogout: () => void;
}

export function Header({
  username,
  isAdmin = false,
  level,
  day,
  date,
  theme,
  availableDays,
  onSelectDay,
  onOpenLevelPicker,
  onOpenAdmin,
  onLogout,
}: HeaderProps) {
  const hasMultipleDays = availableDays.length > 1;
  const sortedAsc = [...availableDays].sort((a, b) => a.day - b.day);
  const currentIdx = sortedAsc.findIndex((entry) => entry.day === day);
  const prevDay = currentIdx > 0 ? sortedAsc[currentIdx - 1].day : null;
  const nextDay =
    currentIdx !== -1 && currentIdx < sortedAsc.length - 1
      ? sortedAsc[currentIdx + 1].day
      : null;

  return (
    <header className="mb-4">
      <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] px-3 py-1.5 shadow-[0_2px_8px_rgba(15,23,42,0.03)]">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[0.78rem] font-bold text-[var(--text-main)]">
            @{username}
          </span>
          <button
            type="button"
            onClick={onOpenLevelPicker}
            aria-label={`현재 레벨 JLPT ${level}, 레벨 변경`}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary-light)] px-2.5 text-[0.76rem] font-bold text-[var(--primary)] hover:border-[var(--primary)]"
          >
            <span>JLPT {level}</span>
            <span aria-hidden="true" className="text-[0.68rem]">▾</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isAdmin && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="min-h-[44px] shrink-0 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-2.5 text-[0.76rem] font-bold text-[#92400e] hover:bg-[#fef3c7]"
            >
              회원 현황
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-[#f8fafc] px-2.5 text-[0.76rem] font-bold text-[var(--text-sub)] hover:bg-[#f1f5f9]"
          >
            로그아웃
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-4 text-center shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <div className="mb-1.5 flex items-center justify-center gap-1.5">
          {hasMultipleDays ? (
            <>
              <button
                type="button"
                disabled={prevDay === null}
                onClick={() => prevDay !== null && onSelectDay(prevDay)}
                aria-label={prevDay !== null ? `이전 회차 Day ${prevDay}` : '이전 회차 없음'}
                className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-[#f8fafc] px-2.5 text-[0.78rem] font-bold text-[var(--text-main)] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                ◀ 이전
              </button>
              <label className="inline-flex min-w-0 flex-1 items-center justify-center">
                <span className="sr-only">학습 회차 선택</span>
                <select
                  value={day}
                  onChange={(e) => onSelectDay(Number(e.target.value))}
                  className="min-h-[44px] w-full max-w-[210px] rounded-xl border border-[var(--primary)] bg-[var(--primary-light)] px-2.5 text-[0.82rem] font-bold text-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
                >
                  {sortedAsc.map((entry) => (
                    <option key={entry.day} value={entry.day}>
                      Day {entry.day} ({entry.date})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={nextDay === null}
                onClick={() => nextDay !== null && onSelectDay(nextDay)}
                aria-label={nextDay !== null ? `다음 회차 Day ${nextDay}` : '다음 회차 없음'}
                className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-[#f8fafc] px-2.5 text-[0.78rem] font-bold text-[var(--text-main)] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                다음 ▶
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--primary)] px-2.5 py-0.5 text-xs font-bold text-white">
                Day {day}
              </span>
              <span className="text-xs font-medium text-[var(--text-sub)]">{date}</span>
            </>
          )}
        </div>
        <h1 className="m-0 text-[1.18rem] font-bold text-[var(--text-main)] keep-all">
          JLPT {level} 일일 학습 &amp; 복습 퀴즈
        </h1>
        <p className="mt-1 mb-0 text-[0.82rem] text-[var(--text-sub)] keep-all">
          테마: {theme} · 실전 5유형 (읽기·표기·문맥·유의어·용법)
        </p>
      </div>
    </header>
  );
}
