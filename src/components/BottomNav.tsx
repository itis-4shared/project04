import type { ActiveTab } from '../types/study';

interface BottomNavProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  checkedCount: number;
  totalWords: number;
  srsDueCount: number;
  wrongWordCount: number;
}

export function BottomNav({
  activeTab,
  onTabChange,
  checkedCount,
  totalWords,
  srsDueCount,
  wrongWordCount,
}: BottomNavProps) {
  const tabs: Array<{
    id: ActiveTab;
    label: string;
    ariaLabel: string;
    badge?: string;
    alertBadge?: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: 'study',
      label: '단어',
      ariaLabel: '오늘의 단어',
      badge: `${checkedCount}/${totalWords}`,
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        </svg>
      ),
    },
    {
      id: 'quiz',
      label: '일일',
      ariaLabel: '일일 퀴즈',
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      ),
    },
    {
      id: 'weekly',
      label: 'Weekly',
      ariaLabel: 'Weekly Quiz',
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      ),
    },
    {
      id: 'srs',
      label: 'SRS',
      ariaLabel: 'SRS 복습',
      badge: srsDueCount > 0 ? String(srsDueCount) : undefined,
      alertBadge: srsDueCount > 0,
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
      ),
    },
    {
      id: 'stats',
      label: '통계',
      ariaLabel: '오답·통계',
      badge: wrongWordCount > 0 ? String(wrongWordCount) : undefined,
      alertBadge: wrongWordCount > 0,
      icon: (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      ),
    },
  ];

  return (
    <nav
      aria-label="하단 학습 메뉴"
      className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t border-[var(--border)] bg-white/95 px-1.5 py-1.5 backdrop-blur-sm shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
    >
      <div className="grid grid-cols-5 gap-1">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              aria-label={tab.ariaLabel}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex min-h-[54px] w-full min-w-0 flex-col items-center justify-center rounded-xl px-1 py-1 text-[0.7rem] font-bold transition-colors ${
                isActive
                  ? 'bg-[var(--primary-light)] text-[var(--primary)]'
                  : 'bg-transparent text-[var(--text-sub)] hover:bg-[#f1f5f9] hover:text-[var(--text-main)]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                {tab.icon}
                {tab.badge && tab.alertBadge && (
                  <span className="absolute -top-1.5 -right-2.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[#ef4444] px-1 py-0 text-[0.6rem] font-bold leading-4 text-white">
                    {tab.badge}
                  </span>
                )}
              </span>
              <span className="mt-1 leading-tight whitespace-nowrap">
                {tab.label}
                {tab.badge && !tab.alertBadge && (
                  <span className="ml-0.5 text-[0.6rem] font-semibold text-[var(--text-sub)]">
                    {tab.badge}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
