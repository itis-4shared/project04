export type JlptLevel = 'N5' | 'N4' | 'N3' | 'N2' | 'N1';

export const JLPT_LEVELS: readonly JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];

export const JLPT_LEVEL_INFO: Record<
  JlptLevel,
  { title: string; badge: string; description: string }
> = {
  N5: {
    title: '기초 입문',
    badge: '초급 1단계',
    description: '기본 생활 한자와 짧고 쉬운 필수 회화 어휘',
  },
  N4: {
    title: '기초 완성',
    badge: '초급 2단계',
    description: '일상·여행·학교 회화의 핵심 한자와 기본 복문',
  },
  N3: {
    title: '중급 도약',
    badge: '중급',
    description: '실생활·직장·사회에서 자주 쓰이는 실용 한자 어휘',
  },
  N2: {
    title: '중고급 실무',
    badge: '중상급',
    description: '비즈니스·뉴스·사설을 읽는 핵심 한자 및 연어',
  },
  N1: {
    title: '최상급 완성',
    badge: '고급',
    description: '학술·언론·공식 문서의 고난도 어휘와 유의어 구분',
  },
};

export interface UserProfile {
  userId: string;
  username: string;
  jlptLevel: JlptLevel | null;
  currentDay: number;
  progressByLevel: Partial<Record<JlptLevel, number>>;
  showFurigana: boolean;
}

export interface SignupCapacity {
  current_users: number;
  max_users: number;
  is_full: boolean;
}

export interface AdminMemberOverview {
  user_id: string;
  username: string;
  is_admin: boolean;
  jlpt_level: JlptLevel | null;
  current_day: number;
  progress_by_level: Partial<Record<JlptLevel, number>>;
  studied_word_count: number;
  srs_card_count: number;
  quiz_count: number;
  last_study_at: string | null;
  created_at: string;
  last_sign_in_at: string | null;
}

export type QuizType =
  | 'kanji_reading'
  | 'kanji_writing'
  | 'context_usage'
  | 'synonym'
  | 'grammar_usage';

export const QUIZ_TYPES: readonly QuizType[] = [
  'kanji_reading',
  'kanji_writing',
  'context_usage',
  'synonym',
  'grammar_usage',
];

export const QUIZ_TYPE_LABELS: Record<QuizType, string> = {
  kanji_reading: '유형 1 · 한자 읽기',
  kanji_writing: '유형 2 · 한자 표기',
  context_usage: '유형 3 · 문맥 규정',
  synonym: '유형 4 · 유의어',
  grammar_usage: '유형 5 · 용법',
};

export const QUIZ_TYPE_SHORT_LABELS: Record<QuizType, string> = {
  kanji_reading: '한자 읽기',
  kanji_writing: '한자 표기',
  context_usage: '문맥 규정',
  synonym: '유의어',
  grammar_usage: '용법',
};

export interface WordExample {
  jp_ruby: string;
  ko: string;
}

export type KanjiFormation = '상형자' | '지사자' | '회의자' | '형성자';

export interface KanjiDetail {
  char: string;
  hun_eum: string;
  radical: string;
  formation: KanjiFormation;
  breakdown: string;
  shinjitai?: string;
}

export interface WordItem {
  id: string;
  kanji: string;
  ruby: string;
  reading: string;
  meaning_ko: string;
  shinjitai_note: string;
  kanji_details?: KanjiDetail[];
  example: WordExample;
}

export interface QuizItem {
  id: number;
  type: QuizType;
  word_id: string;
  targetWord: string;
  targetReading: string;
  targetMeaning: string;
  instruction_ko: string;
  prompt_ruby: string;
  translation_ko: string;
  choices: string[];
  answer_index: number;
  explanation_ko: string;
  choice_details_ko: string[];
}

export interface DayData {
  day: number;
  date: string;
  title: string;
  theme: string;
  words: WordItem[];
  quizzes: QuizItem[];
}

export interface DayIndexEntry {
  day: number;
  date: string;
  file: string;
  theme: string;
  wordCount: number;
  quizCount: number;
}

export interface ContentIndex {
  latestDay: number;
  days: DayIndexEntry[];
  studiedWords: string[];
}

export interface WeeklyQuizItem {
  id: number;
  type: QuizType;
  target_word_id: string;
  targetWord: string;
  targetReading: string;
  targetMeaning: string;
  instruction_ko: string;
  prompt_ruby: string;
  choices: string[];
  answer_index: number;
  translation_ko: string;
  explanation_ko: string;
  choice_details_ko?: string[];
}

export interface WeeklyQuizData {
  week_id: string;
  date: string;
  title: string;
  source_days: number[];
  quizzes: WeeklyQuizItem[];
}

export interface WeeklyIndexEntry {
  week_id: string;
  date: string;
  file: string;
  source_days: number[];
  title: string;
  quizCount: number;
}

export interface WeeklyIndex {
  latestWeekId: string;
  weeks: WeeklyIndexEntry[];
}

export interface AccuracyLogEntry {
  word: string;
  reading: string;
  meaning: string;
  attempts: number;
  correct: number;
  wrong: number;
  lastDate: string;
  note?: string;
}

export type AccuracyLogMap = Record<string, AccuracyLogEntry>;

export interface TypeAccuracyEntry {
  attempts: number;
  correct: number;
  wrong: number;
  lastDate: string | null;
}

export type TypeAccuracyMap = Record<QuizType, TypeAccuracyEntry>;

export interface QuizResultItem {
  quizId: number;
  type: QuizType;
  targetWord: string;
  targetReading: string;
  targetMeaning: string;
  selectedText: string;
  correctText: string;
  isCorrect: boolean;
  explanation_ko: string;
}

export interface QuizResultRecord {
  day: number;
  date: string;
  completedAt: string;
  correctCount: number;
  totalCount: number;
  missedWordIds: string[];
  items: QuizResultItem[];
}

export type WeeklyQuizMode = 'official' | 'recent_wrong';

export interface WeeklyQuizResultRecord {
  weekId: string;
  date: string;
  sourceDays: number[];
  mode: WeeklyQuizMode;
  completedAt: string;
  correctCount: number;
  totalCount: number;
  items: QuizResultItem[];
}

export interface UserSettings {
  showFurigana: boolean;
}

export type SrsRating = 'again' | 'good' | 'easy';

export interface SrsCardState {
  word: string;
  ruby?: string;
  reading: string;
  meaning: string;
  shinjitaiNote?: string;
  exampleJpRuby?: string;
  exampleKo?: string;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  lapses: number;
  dueDate: string;
  lastReviewedDate: string | null;
}

export type SrsStateMap = Record<string, SrsCardState>;

export type ActiveTab = 'study' | 'quiz' | 'weekly' | 'srs' | 'stats';
