import { useCallback, useEffect, useState } from 'react';
import type { AdminMemberOverview } from '../types/study';
import { fetchAdminMemberOverview } from '../utils/supabaseStorage';

const MAX_USERS = 5;

function formatKstDateTime(iso: string | null): string {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

interface AdminMembersViewProps {
  onClose: () => void;
  onLogout: () => void;
}

export function AdminMembersView({ onClose, onLogout }: AdminMembersViewProps) {
  const [members, setMembers] = useState<AdminMemberOverview[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const list = await fetchAdminMemberOverview();
      setMembers(list);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '회원 현황을 불러오는 중 오류가 발생했습니다.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const count = members.length;
  const remaining = Math.max(0, MAX_USERS - count);
  const fillPct = Math.min(100, Math.round((count / MAX_USERS) * 100));

  return (
    <div className="mx-auto w-full max-w-[480px] px-3.5 pt-4 pb-10">
      <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] px-3 py-2 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[#f8fafc] px-3 text-[0.8rem] font-bold text-[var(--text-main)] hover:bg-[#f1f5f9]"
        >
          ← 학습으로 돌아가기
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={loadMembers}
            disabled={isLoading}
            className="min-h-[44px] rounded-xl border border-[var(--primary)]/40 bg-[var(--primary-light)] px-3 text-[0.8rem] font-bold text-[var(--primary)] disabled:opacity-60"
          >
            새로고침
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[#f8fafc] px-2.5 text-[0.76rem] font-bold text-[var(--text-sub)] hover:bg-[#f1f5f9]"
          >
            로그아웃
          </button>
        </div>
      </div>

      <div className="mb-3.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h1 className="m-0 text-[1.08rem] font-bold text-[var(--text-main)]">
            회원 현황 관리 (관리자)
          </h1>
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[0.74rem] font-bold ${
              remaining === 0
                ? 'bg-[var(--wrong-bg)] text-[var(--wrong-text)]'
                : 'bg-[var(--correct-bg)] text-[var(--correct-text)]'
            }`}
          >
            {remaining === 0 ? '정원 마감' : `잔여 ${remaining}석`}
          </span>
        </div>

        <div className="flex items-baseline justify-between text-[0.86rem]">
          <span className="font-bold text-[var(--text-main)]">
            등록 회원 {count} / {MAX_USERS}명
          </span>
          <span className="text-[0.76rem] text-[var(--text-sub)]">{fillPct}% 사용 중</span>
        </div>

        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              remaining === 0 ? 'bg-[#ef4444]' : 'bg-[var(--primary)]'
            }`}
            style={{ width: `${fillPct}%` }}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-8 text-center text-[0.88rem] font-bold text-[var(--text-sub)]">
          회원 현황을 불러오는 중...
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          className="rounded-2xl border border-[var(--wrong-border)] bg-[var(--wrong-bg)] p-5 text-center text-[0.86rem] font-medium text-[var(--wrong-text)] keep-all"
        >
          {errorMessage}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {members.map((member) => {
            const levelEntries = Object.entries(member.progress_by_level ?? {});
            return (
              <article
                key={member.user_id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="text-[0.98rem] font-bold text-[var(--text-main)]">
                      @{member.username}
                    </span>
                    {member.is_admin && (
                      <span className="inline-flex items-center rounded-full border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[0.68rem] font-bold text-[#92400e]">
                        관리자
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {member.jlpt_level ? (
                      <>
                        <span className="inline-flex items-center rounded-full bg-[var(--primary-light)] px-2.5 py-0.5 text-[0.72rem] font-bold text-[var(--primary)]">
                          JLPT {member.jlpt_level}
                        </span>
                        <span className="inline-flex items-center rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[0.72rem] font-bold text-[#334155]">
                          Day {member.current_day}
                        </span>
                      </>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[0.72rem] font-medium text-[var(--text-sub)]">
                        레벨 미선택
                      </span>
                    )}
                  </div>
                </div>

                {levelEntries.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {levelEntries.map(([lvl, day]) => (
                      <span
                        key={lvl}
                        className="rounded-md border border-[var(--border)] bg-[#f8fafc] px-2 py-0.5 text-[0.68rem] font-medium text-[#475569]"
                      >
                        {lvl}: Day {day}
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] px-1 py-2">
                    <div className="text-[0.68rem] text-[var(--text-sub)]">누적 단어</div>
                    <div className="text-[1rem] font-bold text-[var(--text-main)]">
                      {member.studied_word_count}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] px-1 py-2">
                    <div className="text-[0.68rem] text-[var(--text-sub)]">SRS 카드</div>
                    <div className="text-[1rem] font-bold text-[var(--text-main)]">
                      {member.srs_card_count}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[#f8fafc] px-1 py-2">
                    <div className="text-[0.68rem] text-[var(--text-sub)]">퀴즈 응시</div>
                    <div className="text-[1rem] font-bold text-[var(--text-main)]">
                      {member.quiz_count}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-col gap-0.5 text-[0.74rem] text-[var(--text-sub)]">
                  <div>가입일: {formatKstDateTime(member.created_at)}</div>
                  <div>최근 로그인: {formatKstDateTime(member.last_sign_in_at)}</div>
                  <div>최근 학습: {formatKstDateTime(member.last_study_at)}</div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="mt-4 rounded-2xl border border-[#dbeafe] bg-[#eff6ff]/70 p-3.5 text-[0.78rem] leading-[1.6] text-[#334155] keep-all">
        <strong className="text-[var(--primary)]">회원 관리 안내:</strong> 비밀번호 재설정이나 계정 삭제(삭제 시 해당 회원의 학습 기록 자동 정리 및 정원 1자리 즉시 복구)는 Supabase 대시보드의{' '}
        <strong>Authentication → Users</strong> 메뉴에서 처리할 수 있습니다.
      </div>
    </div>
  );
}
