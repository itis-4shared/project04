import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { autoAnnotateJapanese } from './auto_furigana.mjs';
import {
  LEVEL_GUIDELINES,
  annotateKnownWords,
  callGeminiJson,
  detectKoreanPronunciation,
  getKstDateString,
} from './generate_daily.mjs';

const ROOT_DIR = process.cwd();
const VALID_LEVELS = new Set(['N5', 'N4', 'N3', 'N2', 'N1']);

function normalizeLevel(raw) {
  const upper = String(raw ?? 'N3').trim().toUpperCase();
  if (!VALID_LEVELS.has(upper)) {
    throw new Error(`유효하지 않은 JLPT 레벨입니다: ${raw} (허용: N5, N4, N3, N2, N1)`);
  }
  return upper;
}

function inferLevelFromFilePath(filePath) {
  const normalized = String(filePath ?? '').replace(/\\/g, '/');
  const match = normalized.match(/\/data\/(n[1-5])\//i);
  return match ? match[1].toUpperCase() : null;
}

function getLevelWeeklyPaths(level) {
  const levelLower = level.toLowerCase();
  const dataDir = path.join(ROOT_DIR, 'public', 'data', levelLower);
  const weeklyDir = path.join(dataDir, 'weekly');
  return {
    level,
    levelLower,
    dataDir,
    indexPath: path.join(dataDir, 'index.json'),
    weeklyDir,
    weeklyIndexPath: path.join(weeklyDir, 'index.json'),
  };
}

const REQUIRED_QUIZ_TYPES = [
  'kanji_reading',
  'kanji_writing',
  'context_usage',
  'synonym',
  'grammar_usage',
];

const PURE_HIRAGANA_RE = /^[\u3041-\u3096ー]+$/;
const PURE_KANA_RE = /^[\u3041-\u3096\u30A1-\u30FAー]+$/;
const HAS_KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const HANGUL_ANY_RE = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const KANJI_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/g;
const RUBY_TOKEN_RE = /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[([^\[\]\n]+)\]/g;

function stripRubyAndTags(text) {
  return String(text ?? '')
    .replace(/<\/?u>/g, '')
    .replace(RUBY_TOKEN_RE, '$1');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function annotateOutsideUnderline(text, rubyEntries) {
  if (typeof text !== 'string' || !text) return text;
  const parts = text.split(/(<u>[\s\S]*?<\/u>)/g);
  return parts
    .map((part) => (part.startsWith('<u>') ? part : annotateKnownWords(part, rubyEntries)))
    .join('');
}

function annotatePreservingUnderlineTags(text, rubyEntries) {
  if (typeof text !== 'string' || !text) return text;
  const parts = text.split(/(<\/?u>)/g);
  return parts
    .map((part) =>
      part === '<u>' || part === '</u>' ? part : annotateKnownWords(part, rubyEntries)
    )
    .join('');
}

export async function normalizeWeeklyData(data, { wordPool = [] } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const copy = JSON.parse(JSON.stringify(data));

  const byId = new Map();
  const byKanji = new Map();
  const byReading = new Map();
  const rubyEntries = [];

  for (const w of wordPool) {
    if (w.id) byId.set(w.id, w);
    if (w.kanji) byKanji.set(w.kanji, w);
    if (w.reading) byReading.set(w.reading, w);
    if (w.kanji && w.ruby && w.ruby.includes('[')) {
      rubyEntries.push([w.kanji, w.ruby]);
    }
  }

  if (Array.isArray(copy.quizzes)) {
    for (const quiz of copy.quizzes) {
      if (!quiz || typeof quiz !== 'object') continue;
      if (typeof quiz.targetWord === 'string') quiz.targetWord = quiz.targetWord.trim();
      if (typeof quiz.targetReading === 'string') quiz.targetReading = quiz.targetReading.trim();

      let ref = byId.get(quiz.target_word_id);
      if (!ref && quiz.targetWord) ref = byKanji.get(stripRubyAndTags(quiz.targetWord));
      if (!ref && quiz.targetReading) ref = byReading.get(quiz.targetReading);

      if (ref) {
        quiz.target_word_id = ref.id;
        quiz.targetWord = ref.kanji;
        quiz.targetReading = ref.reading;
        quiz.targetMeaning = ref.meaning_ko;
      }

      if (Array.isArray(quiz.choices)) {
        quiz.choices = quiz.choices.map((c) => (typeof c === 'string' ? c.trim() : c));
      }

      if (typeof quiz.prompt_ruby === 'string') {
        if (quiz.type === 'kanji_reading') {
          if (/<u>[\s\S]*?<\/u>/.test(quiz.prompt_ruby)) {
            quiz.prompt_ruby = quiz.prompt_ruby.replace(/<u>([\s\S]*?)<\/u>/g, (_, inner) => {
              const stripped = inner.replace(RUBY_TOKEN_RE, '$1').replace(/\[[^\[\]\n]*\]/g, '');
              return `<u>${stripped}</u>`;
            });
          } else if (ref) {
            if (ref.ruby && quiz.prompt_ruby.includes(ref.ruby)) {
              quiz.prompt_ruby = quiz.prompt_ruby.replace(ref.ruby, `<u>${ref.kanji}</u>`);
            } else if (quiz.prompt_ruby.includes(ref.kanji)) {
              quiz.prompt_ruby = quiz.prompt_ruby.replace(ref.kanji, `<u>${ref.kanji}</u>`);
            }
          }
          const withKnown = annotateOutsideUnderline(quiz.prompt_ruby, rubyEntries);
          quiz.prompt_ruby = await autoAnnotateJapanese(withKnown, {
            protectUnderline: true,
          });
        } else if (quiz.type === 'kanji_writing') {
          if (Array.isArray(quiz.choices)) {
            quiz.choices = quiz.choices.map((c) =>
              typeof c === 'string' ? stripRubyAndTags(c).trim() : c
            );
          }
          if (/<u>[\s\S]*?<\/u>/.test(quiz.prompt_ruby)) {
            quiz.prompt_ruby = quiz.prompt_ruby.replace(/<u>([\s\S]*?)<\/u>/, (_, inner) => {
              const stripped = stripRubyAndTags(inner).trim();
              if (ref && (stripped === ref.kanji || /[\u4E00-\u9FFF]/.test(stripped))) {
                return `<u>${ref.reading}</u>`;
              }
              return `<u>${stripped}</u>`;
            });
          } else if (quiz.targetReading) {
            const r = quiz.targetReading;
            const patterns = [
              `\\*\\*${escapeRegExp(r)}\\*\\*`,
              `__${escapeRegExp(r)}__`,
              `「${escapeRegExp(r)}」`,
              `［${escapeRegExp(r)}］`,
              `（${escapeRegExp(r)}）`,
            ];
            let replaced = false;
            for (const pat of patterns) {
              const re = new RegExp(pat);
              if (re.test(quiz.prompt_ruby)) {
                quiz.prompt_ruby = quiz.prompt_ruby.replace(re, `<u>${r}</u>`);
                replaced = true;
                break;
              }
            }
            if (!replaced && quiz.prompt_ruby.includes(r)) {
              quiz.prompt_ruby = quiz.prompt_ruby.replace(r, `<u>${r}</u>`);
              replaced = true;
            }
            if (!replaced && ref) {
              if (ref.ruby && quiz.prompt_ruby.includes(ref.ruby)) {
                quiz.prompt_ruby = quiz.prompt_ruby.replace(ref.ruby, `<u>${r}</u>`);
              } else if (quiz.prompt_ruby.includes(ref.kanji)) {
                quiz.prompt_ruby = quiz.prompt_ruby.replace(ref.kanji, `<u>${r}</u>`);
              }
            }
          }
          const withKnown = annotateOutsideUnderline(quiz.prompt_ruby, rubyEntries);
          quiz.prompt_ruby = await autoAnnotateJapanese(withKnown, {
            protectUnderline: true,
          });
        } else {
          const withKnownPrompt = annotatePreservingUnderlineTags(
            quiz.prompt_ruby,
            rubyEntries
          );
          quiz.prompt_ruby = await autoAnnotateJapanese(withKnownPrompt, {
            protectUnderline: false,
          });
          if (Array.isArray(quiz.choices)) {
            const annotatedChoices = [];
            for (const c of quiz.choices) {
              if (typeof c === 'string') {
                const withKnownChoice = annotatePreservingUnderlineTags(c, rubyEntries);
                annotatedChoices.push(
                  await autoAnnotateJapanese(withKnownChoice, {
                    protectUnderline: false,
                  })
                );
              } else {
                annotatedChoices.push(c);
              }
            }
            quiz.choices = annotatedChoices;
          }
        }
      }
    }
  }

  return copy;
}

const WEEKLY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['week_id', 'date', 'title', 'source_days', 'quizzes'],
  properties: {
    week_id: { type: 'STRING' },
    date: { type: 'STRING' },
    title: { type: 'STRING' },
    source_days: { type: 'ARRAY', items: { type: 'INTEGER' } },
    quizzes: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: [
          'id',
          'type',
          'target_word_id',
          'targetWord',
          'targetReading',
          'targetMeaning',
          'instruction_ko',
          'prompt_ruby',
          'choices',
          'answer_index',
          'translation_ko',
          'explanation_ko',
          'choice_details_ko',
        ],
        properties: {
          id: { type: 'INTEGER' },
          type: { type: 'STRING', enum: REQUIRED_QUIZ_TYPES },
          target_word_id: { type: 'STRING' },
          targetWord: { type: 'STRING' },
          targetReading: { type: 'STRING' },
          targetMeaning: { type: 'STRING' },
          instruction_ko: { type: 'STRING' },
          prompt_ruby: { type: 'STRING' },
          choices: { type: 'ARRAY', items: { type: 'STRING' } },
          answer_index: { type: 'INTEGER' },
          translation_ko: { type: 'STRING' },
          explanation_ko: { type: 'STRING' },
          choice_details_ko: { type: 'ARRAY', items: { type: 'STRING' } },
        },
      },
    },
  },
};

function findBareKanji(text) {
  const stripped = String(text ?? '').replace(RUBY_TOKEN_RE, '');
  return stripped.match(KANJI_CHAR_RE) ?? [];
}

/**
 * Computes ISO-8601 week identifier (YYYY-Www) for a YYYY-MM-DD date string.
 * Example: "2026-12-27" (Sunday) -> "2026-W52".
 */
export function getIsoWeekId(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function validateWeeklyData(
  data,
  {
    expectedWeekId = null,
    expectedDate = null,
    validWordIds = null,
    expectedQuizCount = 10,
  } = {}
) {
  const errors = [];

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return ['최상위 JSON이 객체가 아닙니다.'];
  }

  if (typeof data.week_id !== 'string' || !/^\d{4}-W\d{2}$/.test(data.week_id)) {
    errors.push(`week_id는 YYYY-Www 형식이어야 합니다. (현재: ${String(data.week_id)})`);
  } else if (expectedWeekId && data.week_id !== expectedWeekId) {
    errors.push(`week_id가 예상 값(${expectedWeekId})과 다릅니다. (현재: ${data.week_id})`);
  }

  if (typeof data.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    errors.push(`date는 YYYY-MM-DD 형식이어야 합니다. (현재: ${String(data.date)})`);
  } else if (expectedDate && data.date !== expectedDate) {
    errors.push(`date가 예상 값(${expectedDate})과 다릅니다. (현재: ${data.date})`);
  }

  if (typeof data.title !== 'string' || !data.title.trim()) {
    errors.push('title이 비어 있습니다.');
  }

  if (!Array.isArray(data.source_days) || data.source_days.length === 0) {
    errors.push('source_days는 최소 1개 이상의 Day 번호 배열이어야 합니다.');
  } else if (!data.source_days.every((d) => Number.isInteger(d) && d > 0)) {
    errors.push('source_days 항목은 모두 양의 정수여야 합니다.');
  }

  if (!Array.isArray(data.quizzes) || data.quizzes.length !== expectedQuizCount) {
    errors.push(
      `quizzes는 정확히 ${expectedQuizCount}문항이어야 합니다. (현재: ${
        Array.isArray(data.quizzes) ? data.quizzes.length : 'not-array'
      })`
    );
  }

  const perTypeTarget = expectedQuizCount / REQUIRED_QUIZ_TYPES.length;
  const typeCounts = Object.fromEntries(REQUIRED_QUIZ_TYPES.map((t) => [t, 0]));
  const seenIds = new Set();

  if (Array.isArray(data.quizzes)) {
    data.quizzes.forEach((quiz, idx) => {
      const prefix = `quizzes[${idx}]`;
      if (!quiz || typeof quiz !== 'object') {
        errors.push(`${prefix}: 객체가 아닙니다.`);
        return;
      }

      if (typeof quiz.id !== 'number' || !Number.isInteger(quiz.id)) {
        errors.push(`${prefix}.id는 정수여야 합니다.`);
      } else if (seenIds.has(quiz.id)) {
        errors.push(`${prefix}.id 중복: ${quiz.id}`);
      } else {
        seenIds.add(quiz.id);
      }

      if (!REQUIRED_QUIZ_TYPES.includes(quiz.type)) {
        errors.push(`${prefix}.type이 유효하지 않습니다: ${String(quiz.type)}`);
      } else {
        typeCounts[quiz.type] += 1;
      }

      if (typeof quiz.target_word_id !== 'string' || !quiz.target_word_id.trim()) {
        errors.push(`${prefix}.target_word_id가 비어 있습니다.`);
      } else if (validWordIds && !validWordIds.has(quiz.target_word_id)) {
        errors.push(
          `${prefix}.target_word_id(${quiz.target_word_id})가 최근 7일 단어 목록에 없습니다.`
        );
      }

      if (typeof quiz.targetWord !== 'string' || !quiz.targetWord.trim()) {
        errors.push(`${prefix}.targetWord가 비어 있습니다.`);
      } else if (HANGUL_ANY_RE.test(quiz.targetWord)) {
        errors.push(`${prefix}.targetWord에 한글이 포함되었습니다.`);
      }

      const isKanjiQuiz = quiz.type === 'kanji_reading' || quiz.type === 'kanji_writing';
      if (isKanjiQuiz && typeof quiz.targetWord === 'string' && quiz.targetWord.trim() && !HAS_KANJI_RE.test(quiz.targetWord)) {
        errors.push(
          `${prefix}: ${quiz.type} 문항은 한자가 포함된 단어를 대상으로 해야 합니다. (현재: ${quiz.targetWord})`
        );
      }

      if (isKanjiQuiz) {
        if (typeof quiz.targetReading !== 'string' || !PURE_HIRAGANA_RE.test(quiz.targetReading)) {
          errors.push(
            `${prefix}.targetReading은 순수 히라가나여야 합니다. (현재: ${String(quiz.targetReading)})`
          );
        }
      } else if (typeof quiz.targetReading !== 'string' || !PURE_KANA_RE.test(quiz.targetReading)) {
        errors.push(
          `${prefix}.targetReading은 히라가나 또는 카타카나여야 합니다. (현재: ${String(quiz.targetReading)})`
        );
      }

      if (typeof quiz.targetMeaning !== 'string' || !quiz.targetMeaning.trim()) {
        errors.push(`${prefix}.targetMeaning이 비어 있습니다.`);
      } else {
        errors.push(
          ...detectKoreanPronunciation(quiz.targetMeaning, `${prefix}.targetMeaning`)
        );
      }

      if (typeof quiz.instruction_ko !== 'string' || !quiz.instruction_ko.trim()) {
        errors.push(`${prefix}.instruction_ko가 비어 있습니다.`);
      }

      if (typeof quiz.translation_ko !== 'string' || !quiz.translation_ko.trim()) {
        errors.push(`${prefix}.translation_ko가 비어 있습니다.`);
      } else {
        errors.push(
          ...detectKoreanPronunciation(quiz.translation_ko, `${prefix}.translation_ko`)
        );
      }

      if (typeof quiz.explanation_ko !== 'string' || !quiz.explanation_ko.trim()) {
        errors.push(`${prefix}.explanation_ko가 비어 있습니다.`);
      } else {
        errors.push(
          ...detectKoreanPronunciation(quiz.explanation_ko, `${prefix}.explanation_ko`)
        );
      }

      if (typeof quiz.prompt_ruby !== 'string' || !quiz.prompt_ruby.trim()) {
        errors.push(`${prefix}.prompt_ruby가 비어 있습니다.`);
      } else {
        if (HANGUL_ANY_RE.test(quiz.prompt_ruby)) {
          errors.push(`${prefix}.prompt_ruby에 한글이 포함되었습니다.`);
        }
        errors.push(...detectKoreanPronunciation(quiz.prompt_ruby, `${prefix}.prompt_ruby`));

        if (quiz.type === 'kanji_reading') {
          const uMatch = quiz.prompt_ruby.match(/<u>([\s\S]*?)<\/u>/);
          if (!uMatch) {
            errors.push(`${prefix}.prompt_ruby: kanji_reading 유형은 <u>한자</u> 밑줄이 필요합니다.`);
          } else if (uMatch[1].includes('[') || uMatch[1].includes(']')) {
            errors.push(
              `${prefix}.prompt_ruby: kanji_reading의 <u>...</u> 안에는 후리가나([읽기])를 넣으면 안 됩니다.`
            );
          }
          const outside = quiz.prompt_ruby.replace(/<u>[\s\S]*?<\/u>/g, '');
          const bareOutside = findBareKanji(outside);
          if (bareOutside.length > 0) {
            errors.push(
              `${prefix}.prompt_ruby: 밑줄 외 한자에 후리가나가 누락되었습니다: ${bareOutside.join('')}`
            );
          }
        } else {
          if (quiz.type === 'kanji_writing') {
            const uMatch = quiz.prompt_ruby.match(/<u>([\s\S]*?)<\/u>/);
            if (!uMatch) {
              errors.push(
                `${prefix}.prompt_ruby: kanji_writing 유형은 <u>히라가나</u> 밑줄이 필요합니다.`
              );
            } else if (!PURE_HIRAGANA_RE.test(uMatch[1])) {
              errors.push(
                `${prefix}.prompt_ruby: kanji_writing의 <u>...</u> 안은 순수 히라가나여야 합니다. (${uMatch[1]})`
              );
            }
          }
          const bare = findBareKanji(quiz.prompt_ruby);
          if (bare.length > 0) {
            errors.push(
              `${prefix}.prompt_ruby에 후리가나가 누락된 한자가 있습니다: ${bare.join('')}`
            );
          }
        }
      }

      if (!Array.isArray(quiz.choices) || quiz.choices.length !== 4) {
        errors.push(`${prefix}.choices는 정확히 4개여야 합니다.`);
      } else {
        if (new Set(quiz.choices).size !== 4) {
          errors.push(`${prefix}.choices에 중복된 보기가 있습니다.`);
        }
        quiz.choices.forEach((choice, cIdx) => {
          if (typeof choice !== 'string' || !choice.trim()) {
            errors.push(`${prefix}.choices[${cIdx}]가 비어 있습니다.`);
            return;
          }
          if (HANGUL_ANY_RE.test(choice)) {
            errors.push(`${prefix}.choices[${cIdx}]에 한글이 포함되었습니다.`);
          }
          errors.push(...detectKoreanPronunciation(choice, `${prefix}.choices[${cIdx}]`));

          if (quiz.type === 'kanji_reading' && !PURE_HIRAGANA_RE.test(choice)) {
            errors.push(
              `${prefix}.choices[${cIdx}]: kanji_reading 보기는 순수 히라가나여야 합니다. (${choice})`
            );
          } else if (
            quiz.type === 'kanji_writing' &&
            (choice.includes('[') || choice.includes(']'))
          ) {
            errors.push(
              `${prefix}.choices[${cIdx}]: kanji_writing 보기에 후리가나를 넣으면 안 됩니다. (${choice})`
            );
          } else if (
            quiz.type === 'context_usage' ||
            quiz.type === 'synonym' ||
            quiz.type === 'grammar_usage'
          ) {
            const bare = findBareKanji(choice);
            if (bare.length > 0) {
              errors.push(
                `${prefix}.choices[${cIdx}]에 후리가나가 누락된 한자가 있습니다: ${bare.join('')}`
              );
            }
          }
        });
      }

      if (
        !Number.isInteger(quiz.answer_index) ||
        quiz.answer_index < 0 ||
        quiz.answer_index > 3
      ) {
        errors.push(
          `${prefix}.answer_index는 0~3 사이의 정수여야 합니다. (현재: ${String(quiz.answer_index)})`
        );
      }

      if (quiz.choice_details_ko !== undefined) {
        if (!Array.isArray(quiz.choice_details_ko) || quiz.choice_details_ko.length !== 4) {
          errors.push(`${prefix}.choice_details_ko는 4개여야 합니다.`);
        } else {
          quiz.choice_details_ko.forEach((detail, dIdx) => {
            if (typeof detail !== 'string' || !detail.trim()) {
              errors.push(`${prefix}.choice_details_ko[${dIdx}]가 비어 있습니다.`);
              return;
            }
            errors.push(
              ...detectKoreanPronunciation(detail, `${prefix}.choice_details_ko[${dIdx}]`)
            );
          });
        }
      }
    });
  }

  for (const type of REQUIRED_QUIZ_TYPES) {
    if (typeCounts[type] !== perTypeTarget) {
      errors.push(
        `퀴즈 유형 ${type}는 정확히 ${perTypeTarget}문항이어야 합니다. (현재: ${typeCounts[type]})`
      );
    }
  }

  return errors;
}

export function buildWeeklyPrompt({
  level = 'N3',
  weekId,
  targetDate,
  sourceDays,
  wordPool,
  quizCount = 10,
  previousErrors = [],
  previousCandidate = null,
}) {
  const levelUpper = normalizeLevel(level);
  const perType = quizCount / REQUIRED_QUIZ_TYPES.length;
  const wordListText = wordPool
    .map(
      (w) =>
        `- id: "${w.id}" | 단어: ${w.kanji} | 읽기: ${w.reading} | 뜻: ${w.meaning_ko} (Day ${w.day})`
    )
    .join('\n');

  const feedbackBlock =
    previousErrors.length > 0
      ? previousCandidate
        ? `\n\n[중요: 부분 수정(Surgical Patch) 모드]
직전 생성 JSON은 대부분 정상이며 아래 ${previousErrors.length}개 항목만 검증에 실패했습니다.
처음부터 새로 만들지 말고, 아래 [직전 생성 JSON]에서 **오류가 지적된 문항/보기만 최소한으로 수정**하고 오류가 없는 나머지 문항은 그대로 유지하여 전체 JSON을 출력하세요.

[수정이 필요한 검증 실패 항목]
${previousErrors.map((e, i) => `${i + 1}. ${e}`).join('\n')}

[직전 생성 JSON]
${JSON.stringify(previousCandidate, null, 2)}\n`
        : `\n\n[이전 시도 검증 실패 항목 — 반드시 모두 수정하세요]\n${previousErrors
            .map((e, i) => `${i + 1}. ${e}`)
            .join('\n')}\n`
      : '';

  return `당신은 JLPT ${levelUpper} 주간 종합 복습 퀴즈 출제 전문가입니다.
최근 학습 단어에서 ${weekId} (${targetDate}, 일요일) 주간 복습 퀴즈 JSON 1개를 생성하세요.

[레벨 난이도 가이드 (${levelUpper})]
- ${LEVEL_GUIDELINES[levelUpper]}

[출제 대상 최근 7일 단어 목록]
${wordListText}

[필수 규칙]
1. 출력은 순수 JSON 객체 1개만 반환 (코드펜스 금지).
2. 출제 문항 수는 정확히 ${quizCount}문항이며, 4개 \`choices\`는 반드시 서로 다른 4개의 값이어야 합니다(중복 보기 절대 금지). 아래 5대 유형을 각 ${perType}문항씩 고르게 출제합니다:
   - \`kanji_reading\` (한자 포함 단어 필수): \`<u>한자</u>\` 밑줄 안에는 후리가나([읽기]) 금지, \`choices\`는 순수 히라가나 4개
     예) \`prompt_ruby\`: \`"駅[えき]の<u>改札</u>を通[とお]りました。"\`
   - \`kanji_writing\` (한자 포함 단어 필수): 반드시 \`<u>순수히라가나</u>\` 밑줄, \`choices\`는 한자 표기 4개(후리가나 금지)
     예) \`prompt_ruby\`: \`"電[でん]車[しゃ]の<u>ちえん</u>が続[つづ]いています。"\`
   - \`context_usage\` (한자 또는 카타카나·히라가나 단어 가능): \`（　　）\` 빈칸 문맥 규정, 모든 한자(기본 동사·명사 포함) 후리가나 필수
   - \`synonym\` (한자 또는 카타카나·히라가나 단어 가능): \`<u>...</u>\` 유의어, 모든 한자 후리가나 필수
   - \`grammar_usage\` (한자 또는 카타카나·히라가나 단어 가능): 제시어 올바른 용법 예문 고르기, 모든 한자 후리가나 필수
3. **기존 일일 퀴즈와 겹치지 않는 새로운 실전 예문**을 작성하되, 예문·지문·보기의 나머지 단어와 문법도 반드시 **실제 JLPT ${levelUpper} 수준**을 지키세요. \`prompt_ruby\`와 \`choices\`에는 한글을 절대 넣지 마세요.
4. **한국어 발음 표기 절대 금지**: 일본어 발음을 한글(예: 아리가또, 발음: 카이삿츠)로 적지 마세요.
5. \`target_word_id\`는 위 목록의 \`id\` 중 하나를 정확히 사용하고, \`targetWord\`, \`targetReading\`, \`targetMeaning\`도 일치시키세요.
6. 모든 문항에 \`translation_ko\`(지문 전체 한국어 번역), \`explanation_ko\`(정답·오답 상세 해설), \`choice_details_ko\`(4개 보기별 상세 해설)를 포함하세요.

[JSON 스키마]
{
  "week_id": "${weekId}",
  "date": "${targetDate}",
  "title": "JLPT ${levelUpper} ${weekId} 주간 종합 복습 퀴즈",
  "source_days": ${JSON.stringify(sourceDays)},
  "quizzes": [
    {
      "id": 1,
      "type": "kanji_reading | kanji_writing | context_usage | synonym | grammar_usage",
      "target_word_id": "위 목록의 id",
      "targetWord": "한자단어",
      "targetReading": "순수히라가나",
      "targetMeaning": "한국어 뜻",
      "instruction_ko": "한국어 지시문",
      "prompt_ruby": "문제 지문",
      "choices": ["보기1", "보기2", "보기3", "보기4"],
      "answer_index": 0,
      "translation_ko": "지문 전체 한국어 번역",
      "explanation_ko": "핵심 해설",
      "choice_details_ko": ["보기1 해설", "보기2 해설", "보기3 해설", "보기4 해설"]
    }
  ]
}${feedbackBlock}`;
}

async function callGemini({ apiKey, model, prompt }) {
  return callGeminiJson({
    apiKey,
    model,
    prompt,
    responseSchema: WEEKLY_RESPONSE_SCHEMA,
    temperature: 0.5,
  });
}

async function readJsonFile(filePath, fallback = null) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return JSON.parse(content);
  } catch (err) {
    if (fallback !== null && err && err.code === 'ENOENT') {
      return fallback;
    }
    throw err;
  }
}

function parseCliArgs(argv) {
  const args = { level: null, validateOnly: null, dryRun: false, force: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--level') {
      args.level = argv[i + 1] ?? '';
      i += 1;
    } else if (argv[i] === '--validate-only') {
      args.validateOnly = argv[i + 1] ?? '';
      i += 1;
    } else if (argv[i] === '--dry-run') {
      args.dryRun = true;
    } else if (argv[i] === '--force') {
      args.force = true;
    }
  }
  return args;
}

async function loadRecentWordPool(indexData) {
  const recentEntries = (indexData.days ?? []).slice(-7);
  const sourceDays = [];
  const wordPool = [];

  for (const entry of recentEntries) {
    const dayPath = path.join(ROOT_DIR, 'public', entry.file);
    const dayData = await readJsonFile(dayPath);
    sourceDays.push(dayData.day);
    for (const w of dayData.words ?? []) {
      wordPool.push({
        day: dayData.day,
        id: w.id,
        kanji: w.kanji,
        ruby: w.ruby,
        reading: w.reading,
        meaning_ko: w.meaning_ko,
      });
    }
  }

  return { sourceDays, wordPool };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const inferredLevel = args.validateOnly ? inferLevelFromFilePath(args.validateOnly) : null;
  const level = normalizeLevel(args.level || inferredLevel || process.env.JLPT_LEVEL || 'N3');
  const { levelLower, indexPath, weeklyDir, weeklyIndexPath } = getLevelWeeklyPaths(level);

  const indexData = await readJsonFile(indexPath, {
    latestDay: 0,
    days: [],
    studiedWords: [],
  });
  const quizCount =
    Number.parseInt(process.env.WEEKLY_QUIZ_COUNT ?? '10', 10) === 5 ? 5 : 10;

  if (args.validateOnly !== null) {
    if (!args.validateOnly) {
      console.error('Error: --validate-only requires a file path.');
      process.exit(1);
    }
    const targetPath = path.resolve(ROOT_DIR, args.validateOnly);
    const weeklyData = await readJsonFile(targetPath);

    // Load referenced source_days word IDs when available
    const validWordIds = new Set();
    for (const dayNum of weeklyData.source_days ?? []) {
      const entry = (indexData.days ?? []).find((d) => d.day === dayNum);
      if (!entry) continue;
      const dayJson = await readJsonFile(path.join(ROOT_DIR, 'public', entry.file), null);
      if (dayJson?.words) {
        for (const w of dayJson.words) validWordIds.add(w.id);
      }
    }

    const errors = validateWeeklyData(weeklyData, {
      validWordIds: validWordIds.size > 0 ? validWordIds : null,
      expectedQuizCount: Array.isArray(weeklyData.quizzes)
        ? weeklyData.quizzes.length === 5
          ? 5
          : 10
        : 10,
    });

    if (errors.length > 0) {
      console.error(
        `Validation FAILED for [${level}] ${args.validateOnly} (${errors.length} error(s)):`
      );
      errors.forEach((e) => console.error(`  - ${e}`));
      process.exit(1);
    }
    console.log(
      `Validation PASSED: [${level}] ${args.validateOnly} (${weeklyData.week_id}, ${weeklyData.quizzes.length} quizzes)`
    );
    return;
  }

  if (!Array.isArray(indexData.days) || indexData.days.length === 0) {
    console.log(`No daily content for ${level}; skipping weekly quiz.`);
    return;
  }

  const targetDate = process.env.TARGET_DATE?.trim() || getKstDateString();
  const weekId = getIsoWeekId(targetDate);
  const rawModel = process.env.GEMINI_MODEL?.trim();
  const model =
    !rawModel || rawModel === 'gemini-2.5-flash'
      ? 'gemini-3.5-flash-lite'
      : rawModel;
  const maxRetries = Math.max(1, Number.parseInt(process.env.MAX_RETRIES ?? '5', 10) || 5);

  const weeklyIndex = await readJsonFile(weeklyIndexPath, {
    latestWeekId: '',
    weeks: [],
  });

  const existing = weeklyIndex.weeks.find((w) => w.week_id === weekId);
  if (existing && !args.force) {
    console.log(
      `[${level}] Already generated for ${weekId} (${existing.file}). Skipping.`
    );
    return;
  }

  const { sourceDays, wordPool } = await loadRecentWordPool(indexData);
  const validWordIds = new Set(wordPool.map((w) => w.id));
  const relativeFile = `data/${levelLower}/weekly/week-${weekId}.json`;
  const outputPath = path.join(weeklyDir, `week-${weekId}.json`);

  if (args.dryRun) {
    console.log(`[DRY RUN] Weekly quiz generation plan (${level}):`);
    console.log(`  - level: ${level}`);
    console.log(`  - week_id: ${weekId}`);
    console.log(`  - targetDate (KST): ${targetDate}`);
    console.log(`  - source_days: [${sourceDays.join(', ')}]`);
    console.log(`  - wordPool count: ${wordPool.length}`);
    console.log(`  - quizCount: ${quizCount}`);
    console.log(`  - model: ${model}`);
    console.log(`  - outputPath: public/${relativeFile}`);
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error('Error: GEMINI_API_KEY environment variable is required.');
    process.exit(1);
  }

  let previousErrors = [];
  let previousCandidate = null;
  let validData = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    console.log(
      `[${level}] [Attempt ${attempt}/${maxRetries}] Generating Weekly Quiz ${weekId} (${targetDate}) using ${model}...`
    );
    const prompt = buildWeeklyPrompt({
      level,
      weekId,
      targetDate,
      sourceDays,
      wordPool,
      quizCount,
      previousErrors,
      previousCandidate,
    });

    let candidate;
    try {
      candidate = await callGemini({ apiKey, model, prompt });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  API/JSON error: ${msg}`);
      previousErrors = [`응답 파싱/호출 오류: ${msg}`];
      previousCandidate = null;
      continue;
    }

    const normalized = await normalizeWeeklyData(candidate, { wordPool });

    const errors = validateWeeklyData(normalized, {
      expectedWeekId: weekId,
      expectedDate: targetDate,
      validWordIds,
      expectedQuizCount: quizCount,
    });

    if (errors.length === 0) {
      validData = normalized;
      console.log(`  Validation PASSED on attempt ${attempt}!`);
      break;
    }

    console.warn(`  Validation failed (${errors.length} error(s)). Retrying...`);
    errors.forEach((e) => console.warn(`    - ${e}`));
    previousErrors = errors;
    previousCandidate = normalized;
  }

  if (!validData) {
    console.error(`[${level}] Failed to generate valid weekly quiz after ${maxRetries} attempts.`);
    process.exit(1);
  }

  await fs.mkdir(weeklyDir, { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(validData, null, 2)}\n`, 'utf8');

  const newEntry = {
    week_id: weekId,
    date: targetDate,
    file: relativeFile,
    source_days: validData.source_days,
    title: validData.title,
    quizCount: validData.quizzes.length,
  };

  const filteredWeeks = weeklyIndex.weeks.filter((w) => w.week_id !== weekId);
  const updatedWeeks = [...filteredWeeks, newEntry].sort((a, b) =>
    a.week_id.localeCompare(b.week_id)
  );
  const updatedWeeklyIndex = {
    latestWeekId: updatedWeeks[updatedWeeks.length - 1].week_id,
    weeks: updatedWeeks,
  };

  await fs.writeFile(
    weeklyIndexPath,
    `${JSON.stringify(updatedWeeklyIndex, null, 2)}\n`,
    'utf8'
  );
  console.log(
    `Saved public/${relativeFile} and updated public/data/${levelLower}/weekly/index.json.`
  );
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
