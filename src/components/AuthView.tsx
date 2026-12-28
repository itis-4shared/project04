import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  isSupabaseConfigured,
  normalizeUsername,
  supabase,
  usernameToAuthEmail,
  validateUsername,
} from '../lib/supabase';
import type { SignupCapacity } from '../types/study';
import { fetchSignupCapacity } from '../utils/supabaseStorage';

interface AuthViewProps {
  onAuthenticated: () => void;
}

type AuthMode = 'login' | 'signup';

function mapAuthError(message: string, mode: AuthMode): { kind: 'error' | 'info'; text: string } {
  const lower = message.toLowerCase();
  if (
    lower.includes('signup_capacity_full') ||
    lower.includes('최대 회원 수') ||
    lower.includes('database error saving new user')
  ) {
    return {
      kind: 'error',
      text: '현재 초기 베타 정원(최대 5명)이 마감되어 신규 가입할 수 없습니다.',
    };
  }
  if (lower.includes('already registered') || lower.includes('user already exists')) {
    return { kind: 'error', text: '이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요.' };
  }
  if (lower.includes('email not confirmed')) {
    return {
      kind: 'info',
      text: '이메일 인증이 활성화되어 있어 바로 로그인할 수 없습니다. 관리자 Supabase 대시보드(Authentication → Sign In / Providers → Email)에서 Confirm email 옵션을 OFF로 변경해 주세요.',
    };
  }
  if (lower.includes('invalid login credentials')) {
    return { kind: 'error', text: '아이디 또는 비밀번호가 올바르지 않습니다.' };
  }
  if (lower.includes('password should be at least')) {
    return { kind: 'error', text: '비밀번호는 최소 6자 이상이어야 합니다.' };
  }
  if (lower.includes('rate limit')) {
    return { kind: 'error', text: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' };
  }
  return {
    kind: 'error',
    text:
      mode === 'signup'
        ? `회원가입 실패: ${message}`
        : `로그인 실패: ${message}`,
  };
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [capacity, setCapacity] = useState<SignupCapacity | null>(null);
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const refreshCapacity = useCallback(async () => {
    const info = await fetchSignupCapacity();
    if (info) setCapacity(info);
  }, []);

  useEffect(() => {
    refreshCapacity();
  }, [refreshCapacity]);

  const handleModeSwitch = (nextMode: AuthMode) => {
    setMode(nextMode);
    setNotice(null);
    setConfirmPassword('');
    if (nextMode === 'signup') {
      refreshCapacity();
    }
  };

  const isSignupClosed = mode === 'signup' && Boolean(capacity?.is_full);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);

    if (!isSupabaseConfigured || !supabase) {
      setNotice({
        kind: 'error',
        text: 'Supabase 환경 변수(VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY)가 설정되어 있지 않습니다.',
      });
      return;
    }

    if (mode === 'signup' && capacity?.is_full) {
      setNotice({
        kind: 'error',
        text: `현재 초기 베타 정원(최대 ${capacity.max_users}명)이 마감되어 신규 가입할 수 없습니다.`,
      });
      return;
    }

    const idError = validateUsername(username);
    if (idError) {
      setNotice({ kind: 'error', text: idError });
      return;
    }

    if (password.length < 6) {
      setNotice({ kind: 'error', text: '비밀번호는 6자 이상 입력해 주세요.' });
      return;
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setNotice({ kind: 'error', text: '비밀번호 확인이 일치하지 않습니다.' });
      return;
    }

    const cleanUsername = normalizeUsername(username);
    const syntheticEmail = usernameToAuthEmail(cleanUsername);

    setIsSubmitting(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: syntheticEmail,
          password,
          options: {
            data: { username: cleanUsername },
          },
        });

        if (error) {
          setNotice(mapAuthError(error.message, 'signup'));
          refreshCapacity();
          return;
        }

        if (data.user && !data.session) {
          setNotice({
            kind: 'info',
            text: '계정은 생성되었으나 즉시 로그인되지 않았습니다. Supabase 대시보드(Authentication → Sign In / Providers → Email)에서 "Confirm email" 옵션을 OFF로 저장한 뒤 다시 로그인해 주세요.',
          });
          setMode('login');
          return;
        }

        onAuthenticated();
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: syntheticEmail,
          password,
        });

        if (error) {
          setNotice(mapAuthError(error.message, 'login'));
          return;
        }

        onAuthenticated();
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? `처리 중 오류가 발생했습니다: ${err.message}`
            : '처리 중 오류가 발생했습니다.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-[480px] flex-col justify-center px-3.5 py-8">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-5 shadow-[0_6px_24px_rgba(15,23,42,0.06)]">
        <div className="mb-4 text-center">
          <span className="inline-flex items-center rounded-full bg-[var(--primary-light)] px-3 py-1 text-[0.76rem] font-bold text-[var(--primary)]">
            JLPT N5 ~ N1 멀티 유저 학습
          </span>
          <h1 className="mt-2.5 mb-1 text-[1.28rem] font-bold text-[var(--text-main)] keep-all">
            JLPT 일일 학습 &amp; 복습 퀴즈
          </h1>
          <p className="m-0 text-[0.83rem] text-[var(--text-sub)] keep-all">
            아이디로 로그인하면 나만의 레벨(N5~N1), 진도, 오답 노트, SRS 기록이 안전하게 동기화됩니다.
          </p>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border)] bg-[#f8fafc] p-1">
          <button
            type="button"
            onClick={() => handleModeSwitch('login')}
            aria-pressed={mode === 'login'}
            className={`min-h-[44px] rounded-lg text-[0.88rem] font-bold transition-colors ${
              mode === 'login'
                ? 'bg-[var(--primary)] text-white shadow-sm'
                : 'bg-transparent text-[var(--text-sub)] hover:bg-[#e2e8f0]/60'
            }`}
          >
            로그인
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('signup')}
            aria-pressed={mode === 'signup'}
            className={`min-h-[44px] rounded-lg text-[0.88rem] font-bold transition-colors ${
              mode === 'signup'
                ? 'bg-[var(--primary)] text-white shadow-sm'
                : 'bg-transparent text-[var(--text-sub)] hover:bg-[#e2e8f0]/60'
            }`}
          >
            회원가입
          </button>
        </div>

        {mode === 'signup' && capacity && (
          <div
            role="status"
            className={`mb-3 rounded-xl border px-3.5 py-2.5 text-center text-[0.8rem] font-bold keep-all ${
              capacity.is_full
                ? 'border-[var(--wrong-border)] bg-[var(--wrong-bg)] text-[var(--wrong-text)]'
                : 'border-[#bfdbfe] bg-[var(--primary-light)] text-[var(--primary)]'
            }`}
          >
            {capacity.is_full
              ? `현재 초기 베타 정원(최대 ${capacity.max_users}명)이 마감되어 신규 가입할 수 없습니다.`
              : `초기 베타 정원: ${capacity.current_users} / ${capacity.max_users}명`}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div>
            <label
              htmlFor="auth-username"
              className="mb-1 block text-[0.82rem] font-bold text-[var(--text-main)]"
            >
              아이디
            </label>
            <input
              id="auth-username"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="예: wife_jp (영문·숫자·_·-, 3~20자)"
              className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-white px-3.5 text-[0.94rem] text-[var(--text-main)] placeholder:text-[#94a3b8] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-[0.82rem] font-bold text-[var(--text-main)]"
            >
              비밀번호
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="6자 이상 입력"
              className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-white px-3.5 text-[0.94rem] text-[var(--text-main)] placeholder:text-[#94a3b8] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
          </div>

          {mode === 'signup' && (
            <div>
              <label
                htmlFor="auth-password-confirm"
                className="mb-1 block text-[0.82rem] font-bold text-[var(--text-main)]"
              >
                비밀번호 확인
              </label>
              <input
                id="auth-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="비밀번호를 한 번 더 입력"
                className="min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-white px-3.5 text-[0.94rem] text-[var(--text-main)] placeholder:text-[#94a3b8] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              />
            </div>
          )}

          {notice && (
            <div
              role="alert"
              className={`rounded-xl border px-3.5 py-2.5 text-[0.82rem] leading-[1.55] font-medium keep-all ${
                notice.kind === 'error'
                  ? 'border-[var(--wrong-border)] bg-[var(--wrong-bg)] text-[var(--wrong-text)]'
                  : 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
              }`}
            >
              {notice.text}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || isSignupClosed}
            className="mt-1 min-h-[48px] w-full rounded-xl bg-[var(--primary)] px-4 py-3 text-[0.96rem] font-bold text-white shadow-sm transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting
              ? mode === 'signup'
                ? '가입 처리 중...'
                : '로그인 중...'
              : mode === 'signup'
                ? isSignupClosed
                  ? '베타 정원 마감'
                  : '아이디로 바로 시작하기'
                : '로그인'}
          </button>
        </form>

        <p className="mt-4 mb-0 text-center text-[0.75rem] text-[var(--text-sub)] keep-all">
          이메일 주소 없이 아이디만으로 간편하게 가입하고, 기기를 바꿔도 학습 기록을 이어갈 수 있습니다.
        </p>
      </div>
    </div>
  );
}
