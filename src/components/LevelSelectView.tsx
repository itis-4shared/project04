import { JLPT_LEVELS, JLPT_LEVEL_INFO, type JlptLevel } from '../types/study';

interface LevelSelectViewProps {
  username: string;
  isAdmin?: boolean;
  currentLevel: JlptLevel | null;
  progressByLevel: Partial<Record<JlptLevel, number>>;
  isSaving: boolean;
  errorMessage?: string | null;
  onSelectLevel: (level: JlptLevel) => void;
  onCancel?: () => void;
  onOpenAdmin?: () => void;
  onLogout: () => void;
}

export function LevelSelectView({
  username,
  isAdmin = false,
  currentLevel,
  progressByLevel,
  isSaving,
  errorMessage,
  onSelectLevel,
  onCancel,
  onOpenAdmin,
  onLogout,
}: LevelSelectViewProps) {
  const isOnboarding = currentLevel === null;

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-[480px] flex-col justify-center px-3.5 py-6">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-5 shadow-[0_6px_24px_rgba(15,23,42,0.06)]">
        <div className="mb-4 flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full bg-[var(--primary-light)] px-2.5 py-1 text-[0.76rem] font-bold text-[var(--primary)]">
            @{username}
          </span>
          <div className="flex items-center gap-1.5">
            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                disabled={isSaving}
                className="min-h-[44px] rounded-xl border border-[#fde68a] bg-[#fffbeb] px-3 text-[0.8rem] font-bold text-[#92400e] hover:bg-[#fef3c7]"
              >
                회원 현황
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              disabled={isSaving}
              className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[#f8fafc] px-3 text-[0.8rem] font-bold text-[var(--text-sub)] hover:bg-[#f1f5f9]"
            >
              로그아웃
            </button>
          </div>
        </div>

        <h1 className="m-0 text-[1.22rem] font-bold text-[var(--text-main)] keep-all">
          {isOnboarding ? '학습할 JLPT 레벨을 선택하세요' : 'JLPT 학습 레벨 변경'}
        </h1>
        <p className="mt-1 mb-4 text-[0.83rem] text-[var(--text-sub)] keep-all">
          {isOnboarding
            ? '선택한 레벨의 Day 1부터 독립적으로 시작합니다. 상단 버튼에서 언제든 레벨을 바꿀 수 있습니다.'
            : '레벨별 진도·오답 노트·SRS 기록은 각각 분리되어 안전하게 유지됩니다.'}
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-[var(--wrong-border)] bg-[var(--wrong-bg)] px-3.5 py-2.5 text-[0.82rem] font-medium text-[var(--wrong-text)] keep-all"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {JLPT_LEVELS.map((level) => {
            const info = JLPT_LEVEL_INFO[level];
            const isSelected = currentLevel === level;
            const savedDay = progressByLevel[level];

            return (
              <button
                key={level}
                type="button"
                disabled={isSaving}
                onClick={() => onSelectLevel(level)}
                className={`flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl border-[1.5px] px-4 py-3 text-left transition-colors disabled:opacity-60 ${
                  isSelected
                    ? 'border-[var(--primary)] bg-[var(--primary-light)]'
                    : 'border-[var(--border)] bg-white hover:border-[var(--primary)]/50 hover:bg-[#f8fafc]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[0.98rem] font-bold ${
                      isSelected
                        ? 'bg-[var(--primary)] text-white'
                        : 'bg-[#f1f5f9] text-[var(--text-main)]'
                    }`}
                  >
                    {level}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[0.95rem] font-bold text-[var(--text-main)]">
                        {info.title}
                      </span>
                      <span className="rounded-full bg-[#e2e8f0]/80 px-2 py-0.5 text-[0.68rem] font-bold text-[#334155]">
                        {info.badge}
                      </span>
                      {savedDay && (
                        <span className="rounded-full bg-[var(--correct-bg)] px-2 py-0.5 text-[0.68rem] font-bold text-[var(--correct-text)]">
                          Day {savedDay} 진행 중
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 mb-0 text-[0.78rem] text-[var(--text-sub)] keep-all">
                      {info.description}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-[0.8rem] font-bold text-[var(--primary)]">
                  {isSelected ? '현재' : '선택'}
                </span>
              </button>
            );
          })}
        </div>

        {onCancel && !isOnboarding && (
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="mt-3.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[#f8fafc] px-4 py-2.5 text-[0.88rem] font-bold text-[var(--text-main)] hover:bg-[#f1f5f9]"
          >
            취소하고 학습으로 돌아가기
          </button>
        )}
      </div>
    </div>
  );
}
