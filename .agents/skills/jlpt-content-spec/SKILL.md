---
name: jlpt-content-spec
description: JLPT N3 일일 10단어 데이터, 5유형 퀴즈 JSON 스키마, Gemini 생성 프롬프트 또는 NotebookLM 내보내기 포맷을 작성하거나 수정할 때 사용합니다.
---

## Shared Kanji Dictionary (`public/data/kanji-dict.json`)
- 공용 상용한자 사전 (`Record<string, KanjiDetail>`).
- 신규 Item-Bank 회차(`day-NNN.json`)는 한자 상세를 중복 저장하지 않고 클라이언트(`src/utils/kanjiDict.ts`)가 `kanji-dict.json`에서 자동 매핑합니다. (기존 회차의 인라인 `kanji_details`도 하위 호환 유지)

## Daily JSON Schema (`public/data/{n5,n4,n3,n2,n1}/day-NNN.json`)
- `day`: number (e.g., 42)
- `date`: string (`YYYY-MM-DD`)
- `words`: exactly 10 items (레벨별 한자 단어 + 카타카나/히라가나 필수 단어 조합)
  - `id`, `kanji`, `ruby` (순수 가나 단어는 `kanji`와 동일, 후리가나 없음), `reading` (한자 단어는 히라가나 전용, 가나 단어는 히라가나/카타카나), `meaning_ko`
  - `shinjitai_note`: string (한자 포함 단어만 작성 — 신자체 특징·부수·어원 설명, 일본어 한글 발음 표기 금지 / 순수 가나 단어는 `""`)
  - `kanji_details?`: array (옵션 — 생략 시 `public/data/kanji-dict.json`에서 자동 매핑. 인라인 작성 시 한자 포함 단어의 각 고유 한자별 구성 원리, 가나·반복부호 `々` 제외 / 순수 가나 단어는 `[]`)
    - `char`: string (단일 한자)
    - `hun_eum`: string (한국어 한자 훈음, 예: `배울 학`)
    - `radical`: string (부수, 예: `子(아들 자)`)
    - `formation`: `'상형자' | '지사자' | '회의자' | '형성자'` (육서 구성 원리)
    - `breakdown`: string (의부/성부·자원 분해 설명, 일본어 한글 발음 표기 금지)
    - `shinjitai?`: string (신자체/구자체 비교, 해당 시 기재)
  - `example`: `{ jp_ruby: string, ko: string }` (`jp_ruby`는 `漢[かん]字[じ]` 형태 마크업 사용 후 `RubyText`에서 파싱; 모든 보조 어휘·문법도 해당 JLPT 레벨 난이도 준수)
- `quizzes`: 5 items (레거시 회차: 5대 유형 각 1문항) **또는** 10 items (Item-Bank 회차: 단어별 1문항씩 총 10문항, 5대 유형 각 2문항씩)
  - 클라이언트는 `src/utils/dailyQuizSelector.ts`로 매 세션 5문항(5대 유형 각 1문항)을 미출제·미응시·오답 우선 추출합니다.
  - `kanji_reading`/`kanji_writing`은 한자 포함 단어 대상.
  - each with: `id`, `type`, `prompt_ruby`, `choices` (4 items), `answer_index`, `explanation_ko`
- 퀴즈 채점 시 해당 Day 10단어 전체가 `user_word_stats`에 누적 등록되며(출제 5단어는 정답률 갱신, 미출제 5단어는 `attempts: 0`), 유형별 통계·현재 Day·오답 SRS가 자동 저장됩니다. 상단 배너는 `{correct}/{total} 정답 ({pct}%)`만 간결히 표시합니다.

## NotebookLM Export Template
- Header: `# JLPT {LEVEL} Day {day} 학습 및 퀴즈 결과 ({date})`
- Section 1: 점수 (`{correct}/{total}`) 및 오답 단어 목록 (원인·해설 포함)
- Section 2: 오늘의 단어 10개 요약표 (한자 / 요미가나 / 뜻 / 신자체 포인트)

## Weekly Quiz JSON Schema (`public/data/{n5,n4,n3,n2,n1}/weekly/week-YYYY-WW.json`)
- `week_id`: string (예: `2026-W52`)
- `date`: string (일요일 날짜, `YYYY-MM-DD`)
- `source_days`: number[] (출제 범위가 된 최근 7일치 Day 번호 배열)
- `quizzes`: 최근 7일 학습 단어에서 출제한 종합 복습 문항 (기본 10문항: 5대 유형별 각 2문항, 또는 설정에 따라 5문항)
  - 5대 공식 유형 필수 포함:
    1. `kanji_reading` (한자 읽기: 채점 전 밑줄 한자의 후리가나 숨김)
    2. `kanji_writing` (한자 표기: 히라가나에 맞는 한자 선택)
    3. `context_usage` (문맥 규정: 빈칸에 알맞은 어휘 선택)
    4. `synonym` (유의어: 밑줄 표현과 가장 가까운 의미 선택)
    5. `grammar_usage` (용법: 핵심 단어가 자연스럽게 쓰인 예문 선택)
  - 각 문항 필드:
    - `id`, `type`, `target_word_id`, `prompt_ruby`, `choices` (4개, 클라이언트 실행 시 무작위 셔플)
    - `answer_index`, `translation_ko` (지문 전체 한국어 번역), `explanation_ko` (정답·오답 상세 해설, 한국어 발음 표기 금지)

## Weekly NotebookLM Export Template
- Header: `# JLPT {LEVEL} Weekly Quiz 복습 결과 ({week_id} / {date})`
- Section 1: 출제 범위(`Day {start}~{end}`), 총점 및 5대 유형별 정답률 요약
- Section 2: 오답 문항 및 취약 단어 복습 노트