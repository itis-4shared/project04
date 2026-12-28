# AGENTS.md

## 1. Project Goal
- Build a mobile-first multi-user Japanese JLPT (N5~N1) study PWA deployed on GitHub Pages.
- Keep storage and platform APIs abstracted behind `src/utils/storage.ts` (backed by `SupabaseStorageAdapter` in `src/utils/supabaseStorage.ts` for authenticated cloud sync) so the app can later be wrapped with Capacitor for iOS/Android App Store release without rewriting UI/domain logic.

## 2. Tech Stack & Constraints
- Framework: React 19 + TypeScript (strict) + Vite + Tailwind CSS.
- Font: Load `Noto Sans JP` for all Japanese text.
- Hosting & Automation: GitHub Pages (static) + GitHub Actions (reads active levels from Supabase `public.active_levels`, fallback `N5, N3`) + Gemini API free tier (`gemini-3.5-flash-lite` or configurable via env `GEMINI_MODEL`).
- Zero paid backend: Auth (ID/PW) and per-user/per-level progress, quiz history, and SRS review states persist in Supabase Free Tier with RLS (`(select auth.uid()) = user_id`), abstracted behind `src/utils/storage.ts` with JSON export/import backup.

## 3. Non-Negotiable Japanese Study Rules
1. **Furigana Required**: All Kanji in word headers, example sentences, and quiz explanations must render via `RubyText` using HTML `<ruby>` / `<rt>` tags (except inside Kanji-reading quiz prompts where reading is what is being tested).
2. **NO Korean Pronunciation Transcription**: Never write Japanese pronunciation in Hangul (e.g., forbidden: "아리가또", "타베루"). Always use Kana/Furigana only.
3. **Shinjitai & Etymology**: Every daily vocabulary item must include Kanji breakdown (신자체/구자체 비교 또는 부수·어원 포인트) and at least one natural, practical example sentence.
4. **Standardized 5 Quiz Types**: Every daily quiz set must cover all 5 JLPT N3 types:
   - `kanji_reading` (한자 읽기)
   - `kanji_writing` (한자 표기)
   - `context_usage` (문맥 규정)
   - `synonym` (유의어/바꿔쓰기)
   - `grammar_usage` (용법)
5. **NotebookLM Sync Output**: Quiz completion screen must provide a one-click "NotebookLM 학습실 복사" button generating clean Markdown summarizing Day, score, missed items, and word notes.

## 4. UI / Mobile UX Rules
- Mobile-first single-column card layout (`max-width: 480px` centered on desktop).
- Ruby text line-height must be at least `2.1` to prevent `<rt>` collisions across wrapped lines.
- Touch targets (buttons, quiz options) must be at least `44px` tall.

## 5. Verification & Safety
- Before reporting any task complete, run:
  1. `npm run typecheck`
  2. `npm run build`
  3. Visually inspect the app in the built-in browser at `390x844` mobile viewport (verify `<ruby>` alignment, quiz flow, and copy button).
- Never hardcode or commit API keys. Read `GEMINI_API_KEY` strictly from environment variables / GitHub Secrets.
- Do not run destructive git commands or push to `main` without explicit user approval.