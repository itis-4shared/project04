import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { alignSurfaceAndReading, autoAnnotateJapanese, toPureHiragana } from './auto_furigana.mjs';

const ROOT_DIR = process.cwd();
const VALID_LEVELS = new Set(['N5', 'N4', 'N3', 'N2', 'N1']);

export const LEVEL_GUIDELINES = {
  N5: '입문 어휘 10개(한자 포함 어휘 6~8개 + 필수 카타카나·히라가나 어휘 2~4개). 반드시 단어뿐만 아니라 예문, 퀴즈 지문, 모든 보기의 나머지 단어와 문법도 실제 JLPT N5 시험 수준(~です/~ます, 기본 조사, 기초 형용사·동사: おおきい, おいしい, いく, かう, たべる, のむ, みる, あう, まいにち, あした 등)만 사용하세요. N4 이상 한자어(会議, 足りる, 友人, 教師, 連絡, 教室 등)나 복문 사용을 금지합니다. synonym 유형도 N5 기초 표현 바꿔쓰기(예: おいしい↔うまい 대신 아주 쉬운 N5 표현)로 출제하세요.',
  N4: '초급 어휘 10개(한자 포함 어휘 6~8개 + 필수 카타카나·히라가나 어휘 2~4개). 예문, 퀴즈 지문, 모든 보기의 나머지 어휘와 문법도 반드시 JLPT N5~N4 범위(~てから, ~と思います, ~ことができます, ~ながら 등)로만 구성하세요. N3 이상 비즈니스·추상 한자어 사용을 금지합니다.',
  N3: '중급 일상·직장 실용 어휘 10개(한자 포함 어휘 7~8개 + 실용 카타카나·히라가나 어휘 2~3개). 실제 JLPT N3 기출 난이도에 맞춰 예문·지문·보기를 구성하고, N2/N1 학술·사설 문어 표현을 과도하게 섞지 마세요.',
  N2: '중고급 비즈니스·뉴스 실용 어휘 10개(한자 포함 어휘 7~8개 + 카타카나·부사·관용 히라가나 어휘 2~3개). 실제 JLPT N2 시험 수준에 맞는 자연스러운 문맥과 보기를 구성하세요.',
  N1: '고급 논설·사회·공식 문서 어휘 10개(한자 포함 어휘 8개 내외 + 고급 카타카나·히라가나 어휘 1~2개). 실제 JLPT N1 시험 수준에 맞는 정교한 유의어 및 용법 구분 예문을 구성하세요.',
};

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

function getLevelPaths(level) {
  const levelLower = level.toLowerCase();
  const dataDir = path.join(ROOT_DIR, 'public', 'data', levelLower);
  return {
    level,
    levelLower,
    dataDir,
    indexPath: path.join(dataDir, 'index.json'),
  };
}

const REQUIRED_QUIZ_TYPES = [
  'kanji_reading',
  'kanji_writing',
  'context_usage',
  'synonym',
  'grammar_usage',
];

const VALID_KANJI_FORMATIONS = ['상형자', '지사자', '회의자', '형성자'];
const SINGLE_KANJI_CHAR_RE = /^[\u4E00-\u9FFF\u3400-\u4DBF]$/;
const KANJI_DETAIL_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/g;

const PURE_HIRAGANA_RE = /^[\u3041-\u3096ー]+$/;
const PURE_KANA_RE = /^[\u3041-\u3096\u30A1-\u30FAー]+$/;
const HAS_KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const HANGUL_ANY_RE = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const KANJI_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/g;
const RUBY_TOKEN_RE = /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[([^\[\]\n]+)\]/g;
const KOREAN_PRONUNCIATION_LABEL_RE = /(?:발음|읽기|소리)\s*[:：]\s*[가-힣]/;
const KOREAN_READ_AS_RE = /['"‘“][가-힣\s·-]+['"’”]\s*(?:로|으로)\s*읽/;
const STANDALONE_KANA_HANGUL_PAREN_RE =
  /(?:^|[\s,.;:!?'"“”‘’()（）\-—/])([\u3041-\u3096\u30A1-\u30FAー]{2,})\s*[（(]\s*([가-힣][가-힣\s·-]*)\s*[)）]/g;

const HANGUL_CHOSEONG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

const KANA_SMALL_ATTACH = new Set(['ゃ', 'ゅ', 'ょ', 'ゎ', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ']);
const KANA_O_ROW = new Set(['お', 'こ', 'ご', 'そ', 'ぞ', 'と', 'ど', 'の', 'ほ', 'ぼ', 'ぽ', 'も', 'よ', 'ろ', 'ょ']);
const KANA_E_ROW = new Set(['え', 'け', 'げ', 'せ', 'ぜ', 'て', 'で', 'ね', 'へ', 'べ', 'ぺ', 'め', 'れ', 'ぇ']);
const PHONETIC_HINT_SYLLABLE_RE = /[츠쯔쿠루토또테데네세케게베페샤슈쇼챠츄쵸쟈쥬죠]/;
const KOREAN_PREDICATE_SUFFIX_RE = /(?:하다|되다|이다|없다|있다|나다|시키다|받다|주다)$/;

function katakanaToHiragana(str) {
  return str.replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

function getKanaChoseongSet(ch) {
  if ('あいうえおやゆよわを'.includes(ch)) return ['ㅇ'];
  if ('かきくけこがぎぐげご'.includes(ch)) return ['ㄱ', 'ㅋ', 'ㄲ'];
  if ('さしすせそざじずぜぞ'.includes(ch)) return ['ㅅ', 'ㅆ', 'ㅈ', 'ㅉ'];
  if ('たちつてとだぢづでど'.includes(ch)) return ['ㅌ', 'ㄷ', 'ㄸ', 'ㅈ', 'ㅊ', 'ㅉ', 'ㅅ', 'ㅆ'];
  if ('なにぬねのん'.includes(ch)) return ['ㄴ'];
  if ('はひふへほばびぶべぼぱぴぷぺぽ'.includes(ch)) return ['ㅎ', 'ㅂ', 'ㅍ', 'ㅃ'];
  if ('まみむめも'.includes(ch)) return ['ㅁ'];
  if ('らりるれろ'.includes(ch)) return ['ㄹ', 'ㄴ'];
  return [];
}

function collapseKanaToGroups(rawKana, dropOptionalLongVowel) {
  const hira = katakanaToHiragana(rawKana);
  const groups = [];
  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    const prev = i > 0 ? hira[i - 1] : '';
    if (KANA_SMALL_ATTACH.has(ch) && groups.length > 0) continue;
    if ((ch === 'っ' || ch === 'ん') && groups.length > 0) continue;
    if (ch === 'ー' && groups.length > 0) continue;
    if (
      dropOptionalLongVowel &&
      groups.length > 0 &&
      ((ch === 'う' && KANA_O_ROW.has(prev)) || (ch === 'い' && KANA_E_ROW.has(prev)))
    ) {
      continue;
    }
    groups.push(getKanaChoseongSet(ch));
  }
  return groups;
}

/**
 * Returns true only when parenthesized Hangul after kana looks like a phonetic
 * transcription of that kana (e.g., "かいさつ(카이삿츠)"), NOT a Korean meaning
 * (e.g., "しんちょく(진척)", "しめきり(마감)").
 */
export function isLikelyKanaPhoneticHangul(kana, hangul) {
  const cleanHangul = String(hangul ?? '').trim();
  if (!cleanHangul) return false;
  if (/[\s,/·]/.test(cleanHangul)) return false;
  if (KOREAN_PREDICATE_SUFFIX_RE.test(cleanHangul)) return false;

  const syllables = cleanHangul.match(/[가-힣]/g) ?? [];
  if (syllables.length < 2) return false;

  const hChoseongs = syllables.map(
    (s) => HANGUL_CHOSEONG[Math.floor((s.charCodeAt(0) - 0xac00) / 588)]
  );

  const variants = [
    collapseKanaToGroups(kana, true),
    collapseKanaToGroups(kana, false),
  ];

  for (const groups of variants) {
    if (syllables.length === 2) {
      if (groups.length !== 2 && groups.length !== 3) continue;
      if (groups.length >= 2 && groups[0].includes(hChoseongs[0]) && groups[1].includes(hChoseongs[1])) {
        if (PHONETIC_HINT_SYLLABLE_RE.test(cleanHangul)) {
          return true;
        }
      }
      continue;
    }

    // 3+ Hangul syllables
    if (Math.abs(syllables.length - groups.length) > 1) continue;
    const minLen = Math.min(syllables.length, groups.length);
    let matches = 0;
    for (let i = 0; i < minLen; i++) {
      if (groups[i].includes(hChoseongs[i])) matches += 1;
    }
    const required = Math.ceil(minLen * 0.75);
    if (matches >= required) {
      return true;
    }
  }

  return false;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Deterministically wraps bare occurrences of known vocabulary kanji with their
 * ruby annotations while leaving already-annotated `漢[かん]字[じ]` spans untouched.
 */
export function annotateKnownWords(text, rubyEntries) {
  if (typeof text !== 'string' || !text || !rubyEntries?.length) return text;

  const sorted = [...rubyEntries]
    .filter(([k, r]) => typeof k === 'string' && k.length >= 1 && typeof r === 'string' && r.includes('['))
    .sort((a, b) => b[0].length - a[0].length);
  if (!sorted.length) return text;

  // Split into alternating plain/annotated segments, processing only plain segments
  let segments = [];
  let lastIndex = 0;
  RUBY_TOKEN_RE.lastIndex = 0;
  let match = RUBY_TOKEN_RE.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({ annotated: false, value: text.slice(lastIndex, match.index) });
    }
    segments.push({ annotated: true, value: match[0] });
    lastIndex = match.index + match[0].length;
    match = RUBY_TOKEN_RE.exec(text);
  }
  if (lastIndex < text.length) {
    segments.push({ annotated: false, value: text.slice(lastIndex) });
  }

  for (const [kanji, ruby] of sorted) {
    const re = new RegExp(escapeRegExp(kanji), 'g');
    const nextSegments = [];
    for (const seg of segments) {
      if (seg.annotated) {
        nextSegments.push(seg);
        continue;
      }
      let cursor = 0;
      re.lastIndex = 0;
      let m = re.exec(seg.value);
      while (m !== null) {
        if (m.index > cursor) {
          nextSegments.push({ annotated: false, value: seg.value.slice(cursor, m.index) });
        }
        nextSegments.push({ annotated: true, value: ruby });
        cursor = m.index + m[0].length;
        m = re.exec(seg.value);
      }
      if (cursor < seg.value.length) {
        nextSegments.push({ annotated: false, value: seg.value.slice(cursor) });
      }
    }
    segments = nextSegments;
  }

  return segments.map((s) => s.value).join('');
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

function stripBracketsInsideUnderline(text) {
  return text.replace(/<u>([\s\S]*?)<\/u>/g, (_, inner) => {
    const stripped = inner.replace(RUBY_TOKEN_RE, '$1').replace(/\[[^\[\]\n]*\]/g, '');
    return `<u>${stripped}</u>`;
  });
}

/**
 * Deterministically normalizes minor Gemini formatting drift before strict validation.
 */
export async function normalizeDayData(
  data,
  { studiedWordsSet = new Set(), nextDay = null } = {}
) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const copy = JSON.parse(JSON.stringify(data));
  const padded = nextDay ? String(nextDay).padStart(3, '0') : null;

  // 1. Normalize words, self-repair broken ruby, & sync okurigana
  const origKanjiAliases = [];
  if (Array.isArray(copy.words)) {
    for (let idx = 0; idx < copy.words.length; idx++) {
      const word = copy.words[idx];
      if (!word || typeof word !== 'object') continue;
      if (typeof word.id === 'string') word.id = word.id.trim();
      else if (padded) word.id = `day${padded}-w${String(idx + 1).padStart(2, '0')}`;
      if (typeof word.kanji === 'string') word.kanji = word.kanji.trim();
      if (typeof word.ruby === 'string') word.ruby = word.ruby.trim();
      if (typeof word.reading === 'string') word.reading = word.reading.trim();
      if (typeof word.meaning_ko === 'string') word.meaning_ko = word.meaning_ko.trim();

      if (typeof word.kanji === 'string' && word.kanji && !HAS_KANJI_RE.test(word.kanji)) {
        // Pure Hiragana / Katakana word: no furigana, no shinjitai note, no kanji_details
        word.ruby = word.kanji;
        word.shinjitai_note = typeof word.shinjitai_note === 'string' ? word.shinjitai_note.trim() : '';
        word.kanji_details = [];
      } else if (
        typeof word.kanji === 'string' &&
        word.kanji &&
        !HANGUL_ANY_RE.test(word.kanji) &&
        typeof word.reading === 'string' &&
        PURE_HIRAGANA_RE.test(word.reading) &&
        (!word.ruby ||
          HANGUL_ANY_RE.test(word.ruby) ||
          findBareKanji(word.ruby).length > 0)
      ) {
        const rebuilt = alignSurfaceAndReading(word.kanji, word.reading);
        if (rebuilt && findBareKanji(rebuilt).length === 0) {
          word.ruby = rebuilt;
        } else {
          word.ruby = await autoAnnotateJapanese(word.kanji, { protectUnderline: false });
        }
      }

      if (typeof word.ruby === 'string' && word.ruby && typeof word.kanji === 'string') {
        const stripped = stripRubyAndTags(word.ruby);
        if (
          stripped &&
          stripped !== word.kanji &&
          !HANGUL_ANY_RE.test(stripped) &&
          !studiedWordsSet.has(stripped)
        ) {
          origKanjiAliases.push([word.kanji, word.ruby]);
          word.kanji = stripped;
        }
      }
    }
  }

  const rubyEntries = [
    ...(Array.isArray(copy.words) ? copy.words : [])
      .filter(
        (w) =>
          w &&
          typeof w.kanji === 'string' &&
          typeof w.ruby === 'string' &&
          w.ruby.includes('[')
      )
      .map((w) => [w.kanji, w.ruby]),
    ...origKanjiAliases,
  ];

  // Annotate known words + fallback kuromoji auto-furigana inside each word's example sentence
  if (Array.isArray(copy.words)) {
    for (const word of copy.words) {
      if (word?.example?.jp_ruby && typeof word.example.jp_ruby === 'string') {
        const withKnown = annotateKnownWords(word.example.jp_ruby, rubyEntries);
        word.example.jp_ruby = await autoAnnotateJapanese(withKnown, {
          protectUnderline: false,
        });
      }
    }
  }

  // 2. Build lookups for quiz normalization
  const wordById = new Map();
  const wordByKanji = new Map();
  const wordByReading = new Map();
  for (const w of Array.isArray(copy.words) ? copy.words : []) {
    if (!w || typeof w !== 'object') continue;
    if (w.id) wordById.set(w.id, w);
    if (w.kanji) wordByKanji.set(w.kanji, w);
    if (w.reading) wordByReading.set(w.reading, w);
  }
  for (const [aliasKanji] of origKanjiAliases) {
    const matched = (Array.isArray(copy.words) ? copy.words : []).find(
      (w) => w && w.kanji && w.kanji.startsWith(aliasKanji)
    );
    if (matched && !wordByKanji.has(aliasKanji)) {
      wordByKanji.set(aliasKanji, matched);
    }
  }

  if (Array.isArray(copy.quizzes)) {
    for (const quiz of copy.quizzes) {
      if (!quiz || typeof quiz !== 'object') continue;
      if (typeof quiz.targetWord === 'string') quiz.targetWord = quiz.targetWord.trim();
      if (typeof quiz.targetReading === 'string') quiz.targetReading = quiz.targetReading.trim();

      let refWord = wordById.get(quiz.word_id);
      if (!refWord && quiz.targetWord) {
        refWord = wordByKanji.get(stripRubyAndTags(quiz.targetWord));
      }
      if (!refWord && quiz.targetReading) {
        refWord = wordByReading.get(quiz.targetReading);
      }

      if (refWord) {
        quiz.word_id = refWord.id;
        quiz.targetWord = refWord.kanji;
        quiz.targetReading = refWord.reading;
        quiz.targetMeaning = refWord.meaning_ko;
      }

      if (Array.isArray(quiz.choices)) {
        quiz.choices = quiz.choices.map((c) => (typeof c === 'string' ? c.trim() : c));
      }

      if (typeof quiz.prompt_ruby === 'string') {
        if (quiz.type === 'kanji_reading') {
          if (/<u>[\s\S]*?<\/u>/.test(quiz.prompt_ruby)) {
            quiz.prompt_ruby = stripBracketsInsideUnderline(quiz.prompt_ruby);
          } else if (refWord) {
            if (quiz.prompt_ruby.includes(refWord.ruby)) {
              quiz.prompt_ruby = quiz.prompt_ruby.replace(
                refWord.ruby,
                `<u>${refWord.kanji}</u>`
              );
            } else if (quiz.prompt_ruby.includes(refWord.kanji)) {
              quiz.prompt_ruby = quiz.prompt_ruby.replace(
                refWord.kanji,
                `<u>${refWord.kanji}</u>`
              );
            }
          }
          const withKnown = annotateOutsideUnderline(quiz.prompt_ruby, rubyEntries);
          quiz.prompt_ruby = await autoAnnotateJapanese(withKnown, {
            protectUnderline: true,
          });
          if (Array.isArray(quiz.choices)) {
            const fixedChoices = [];
            for (const c of quiz.choices) {
              if (typeof c === 'string' && HAS_KANJI_RE.test(c)) {
                fixedChoices.push(await toPureHiragana(stripRubyAndTags(c).trim()));
              } else {
                fixedChoices.push(c);
              }
            }
            quiz.choices = fixedChoices;
          }
        } else if (quiz.type === 'kanji_writing') {
          if (Array.isArray(quiz.choices)) {
            quiz.choices = quiz.choices.map((c) =>
              typeof c === 'string' ? stripRubyAndTags(c).trim() : c
            );
          }
          if (/<u>[\s\S]*?<\/u>/.test(quiz.prompt_ruby)) {
            quiz.prompt_ruby = quiz.prompt_ruby.replace(/<u>([\s\S]*?)<\/u>/, (_, inner) => {
              const stripped = stripRubyAndTags(inner).trim();
              if (
                refWord &&
                (stripped === refWord.kanji || /[\u4E00-\u9FFF]/.test(stripped))
              ) {
                return `<u>${refWord.reading}</u>`;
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
            if (!replaced && refWord) {
              if (quiz.prompt_ruby.includes(refWord.ruby)) {
                quiz.prompt_ruby = quiz.prompt_ruby.replace(refWord.ruby, `<u>${r}</u>`);
              } else if (quiz.prompt_ruby.includes(refWord.kanji)) {
                quiz.prompt_ruby = quiz.prompt_ruby.replace(refWord.kanji, `<u>${r}</u>`);
              }
            }
          }
          const withKnown = annotateOutsideUnderline(quiz.prompt_ruby, rubyEntries);
          quiz.prompt_ruby = await autoAnnotateJapanese(withKnown, {
            protectUnderline: true,
          });
          if (Array.isArray(quiz.choices)) {
            const fixedChoices = [];
            for (const c of quiz.choices) {
              if (typeof c === 'string' && HAS_KANJI_RE.test(c)) {
                fixedChoices.push(await toPureHiragana(stripRubyAndTags(c).trim()));
              } else {
                fixedChoices.push(c);
              }
            }
            quiz.choices = fixedChoices;
          }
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

const DAILY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['day', 'date', 'title', 'theme', 'words', 'quizzes'],
  properties: {
    day: { type: 'INTEGER' },
    date: { type: 'STRING' },
    title: { type: 'STRING' },
    theme: { type: 'STRING' },
    words: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['id', 'kanji', 'ruby', 'reading', 'meaning_ko', 'shinjitai_note', 'kanji_details', 'example'],
        properties: {
          id: { type: 'STRING' },
          kanji: { type: 'STRING' },
          ruby: { type: 'STRING' },
          reading: { type: 'STRING' },
          meaning_ko: { type: 'STRING' },
          shinjitai_note: { type: 'STRING' },
          kanji_details: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              required: ['char', 'hun_eum', 'radical', 'formation', 'breakdown'],
              properties: {
                char: { type: 'STRING' },
                hun_eum: { type: 'STRING' },
                radical: { type: 'STRING' },
                formation: { type: 'STRING', enum: VALID_KANJI_FORMATIONS },
                breakdown: { type: 'STRING' },
                shinjitai: { type: 'STRING' },
              },
            },
          },
          example: {
            type: 'OBJECT',
            required: ['jp_ruby', 'ko'],
            properties: {
              jp_ruby: { type: 'STRING' },
              ko: { type: 'STRING' },
            },
          },
        },
      },
    },
    quizzes: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: [
          'id',
          'type',
          'word_id',
          'targetWord',
          'targetReading',
          'targetMeaning',
          'instruction_ko',
          'prompt_ruby',
          'translation_ko',
          'choices',
          'answer_index',
          'explanation_ko',
          'choice_details_ko',
        ],
        properties: {
          id: { type: 'INTEGER' },
          type: { type: 'STRING', enum: REQUIRED_QUIZ_TYPES },
          word_id: { type: 'STRING' },
          targetWord: { type: 'STRING' },
          targetReading: { type: 'STRING' },
          targetMeaning: { type: 'STRING' },
          instruction_ko: { type: 'STRING' },
          prompt_ruby: { type: 'STRING' },
          translation_ko: { type: 'STRING' },
          choices: { type: 'ARRAY', items: { type: 'STRING' } },
          answer_index: { type: 'INTEGER' },
          explanation_ko: { type: 'STRING' },
          choice_details_ko: { type: 'ARRAY', items: { type: 'STRING' } },
        },
      },
    },
  },
};

export function getKstDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function stripRubyAndTags(text) {
  return String(text ?? '')
    .replace(/<\/?u>/g, '')
    .replace(RUBY_TOKEN_RE, '$1');
}

function findBareKanji(text) {
  const stripped = String(text ?? '').replace(RUBY_TOKEN_RE, '');
  return stripped.match(KANJI_CHAR_RE) ?? [];
}

/**
 * Checks for prohibited Hangul pronunciation transcriptions.
 * Returns an array of descriptive error strings (empty if clean).
 */
export function detectKoreanPronunciation(value, fieldPath = 'root') {
  const errors = [];
  if (typeof value !== 'string') return errors;

  // 1. Hangul inside any ruby reading bracket [...]
  RUBY_TOKEN_RE.lastIndex = 0;
  let rubyMatch = RUBY_TOKEN_RE.exec(value);
  while (rubyMatch !== null) {
    if (HANGUL_ANY_RE.test(rubyMatch[2])) {
      errors.push(
        `${fieldPath}: 후리가나 괄호 [${rubyMatch[2]}] 안에 한글이 포함되어 있습니다.`
      );
    }
    rubyMatch = RUBY_TOKEN_RE.exec(value);
  }

  // 2. Explicit Korean pronunciation labels (e.g., "발음: 카이삿츠")
  if (KOREAN_PRONUNCIATION_LABEL_RE.test(value)) {
    errors.push(
      `${fieldPath}: 한국어 발음 표기 패턴(발음:/읽기:/소리:)이 감지되었습니다.`
    );
  }

  // 3. Explicit "'카이삿츠'로 읽..." pattern
  if (KOREAN_READ_AS_RE.test(value)) {
    errors.push(
      `${fieldPath}: 한국어로 발음을 읽어 적은 표현이 감지되었습니다.`
    );
  }

  // 4. Standalone kana followed by parenthesized Hangul phonetic approximation
  // (allows legitimate Korean meanings such as "しんちょく(진척)", "しめきり(마감)")
  STANDALONE_KANA_HANGUL_PAREN_RE.lastIndex = 0;
  let kanaMatch = STANDALONE_KANA_HANGUL_PAREN_RE.exec(value);
  while (kanaMatch !== null) {
    if (isLikelyKanaPhoneticHangul(kanaMatch[1], kanaMatch[2])) {
      errors.push(
        `${fieldPath}: 가나 뒤 괄호 한글 발음 표기 의심("${kanaMatch[1]}(${kanaMatch[2]})").`
      );
    }
    kanaMatch = STANDALONE_KANA_HANGUL_PAREN_RE.exec(value);
  }

  return errors;
}

/**
 * Validates a single KanjiDetail object (shared by inline word.kanji_details and kanji-dict.json).
 */
export function validateKanjiDetail(detail, dPrefix = 'kanji_detail') {
  const errors = [];
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) {
    return [`${dPrefix}: 객체가 아닙니다.`];
  }
  if (typeof detail.char !== 'string' || !SINGLE_KANJI_CHAR_RE.test(detail.char)) {
    errors.push(
      `${dPrefix}.char는 단일 한자여야 합니다. (현재: ${String(detail.char)})`
    );
  }
  if (typeof detail.hun_eum !== 'string' || !detail.hun_eum.trim()) {
    errors.push(`${dPrefix}.hun_eum이 비어 있습니다.`);
  } else {
    errors.push(...detectKoreanPronunciation(detail.hun_eum, `${dPrefix}.hun_eum`));
  }
  if (typeof detail.radical !== 'string' || !detail.radical.trim()) {
    errors.push(`${dPrefix}.radical이 비어 있습니다.`);
  } else {
    errors.push(...detectKoreanPronunciation(detail.radical, `${dPrefix}.radical`));
  }
  if (!VALID_KANJI_FORMATIONS.includes(detail.formation)) {
    errors.push(
      `${dPrefix}.formation은 ${VALID_KANJI_FORMATIONS.join('/')} 중 하나여야 합니다. (현재: ${String(detail.formation)})`
    );
  }
  if (typeof detail.breakdown !== 'string' || !detail.breakdown.trim()) {
    errors.push(`${dPrefix}.breakdown이 비어 있습니다.`);
  } else {
    errors.push(...detectKoreanPronunciation(detail.breakdown, `${dPrefix}.breakdown`));
  }
  if (detail.shinjitai !== undefined) {
    if (typeof detail.shinjitai !== 'string') {
      errors.push(`${dPrefix}.shinjitai는 문자열이어야 합니다.`);
    } else {
      errors.push(...detectKoreanPronunciation(detail.shinjitai, `${dPrefix}.shinjitai`));
    }
  }
  return errors;
}

/**
 * Validates a daily JLPT JSON payload against the project schema and rules.
 * Supports both legacy 5-question Days and 10-question Item-Bank Days, as well as
 * shared `kanjiDict` lookups when inline `word.kanji_details` is omitted.
 */
export function validateDayData(
  data,
  {
    expectedDay = null,
    expectedDate = null,
    studiedWords = [],
    allowSelfWords = new Set(),
    requireKanjiDetails = true,
    expectedQuizCount = null,
    kanjiDict = null,
  } = {}
) {
  const errors = [];

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return ['최상위 JSON이 객체가 아닙니다.'];
  }

  if (typeof data.day !== 'number' || !Number.isInteger(data.day) || data.day < 1) {
    errors.push(`day는 양의 정수여야 합니다. (현재: ${String(data.day)})`);
  } else if (expectedDay !== null && data.day !== expectedDay) {
    errors.push(`day가 예상 값(${expectedDay})과 다릅니다. (현재: ${data.day})`);
  }

  if (typeof data.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    errors.push(`date는 YYYY-MM-DD 형식이어야 합니다. (현재: ${String(data.date)})`);
  } else if (expectedDate !== null && data.date !== expectedDate) {
    errors.push(`date가 예상 값(${expectedDate})과 다릅니다. (현재: ${data.date})`);
  }

  if (typeof data.title !== 'string' || !data.title.trim()) {
    errors.push('title이 비어 있습니다.');
  }
  if (typeof data.theme !== 'string' || !data.theme.trim()) {
    errors.push('theme이 비어 있습니다.');
  }

  const forbiddenWords = new Set(
    studiedWords.filter((w) => !allowSelfWords.has(w))
  );

  // Validate words
  if (!Array.isArray(data.words) || data.words.length !== 10) {
    errors.push(
      `words는 정확히 10개여야 합니다. (현재: ${
        Array.isArray(data.words) ? data.words.length : 'not-array'
      })`
    );
  }

  const wordById = new Map();
  const seenKanji = new Set();

  if (Array.isArray(data.words)) {
    data.words.forEach((word, idx) => {
      const prefix = `words[${idx}]`;
      if (!word || typeof word !== 'object') {
        errors.push(`${prefix}: 객체가 아닙니다.`);
        return;
      }

      if (typeof word.id !== 'string' || !word.id.trim()) {
        errors.push(`${prefix}.id가 비어 있습니다.`);
      } else if (wordById.has(word.id)) {
        errors.push(`${prefix}.id 중복: ${word.id}`);
      } else {
        wordById.set(word.id, word);
      }

      if (typeof word.kanji !== 'string' || !word.kanji.trim()) {
        errors.push(`${prefix}.kanji가 비어 있습니다.`);
      } else {
        if (HANGUL_ANY_RE.test(word.kanji)) {
          errors.push(`${prefix}.kanji에 한글이 포함되었습니다.`);
        }
        if (seenKanji.has(word.kanji)) {
          errors.push(`${prefix}.kanji 중복: ${word.kanji}`);
        }
        seenKanji.add(word.kanji);
        if (forbiddenWords.has(word.kanji)) {
          errors.push(`${prefix}.kanji가 기존 학습 단어와 중복됩니다: ${word.kanji}`);
        }
      }

      const hasKanji = typeof word.kanji === 'string' && HAS_KANJI_RE.test(word.kanji);

      if (hasKanji) {
        if (typeof word.reading !== 'string' || !PURE_HIRAGANA_RE.test(word.reading)) {
          errors.push(
            `${prefix}.reading은 순수 히라가나여야 합니다. (현재: ${String(word.reading)})`
          );
        }
      } else if (typeof word.reading !== 'string' || !PURE_KANA_RE.test(word.reading)) {
        errors.push(
          `${prefix}.reading은 히라가나 또는 카타카나여야 합니다. (현재: ${String(word.reading)})`
        );
      }

      if (typeof word.ruby !== 'string' || !word.ruby.trim()) {
        errors.push(`${prefix}.ruby가 비어 있습니다.`);
      } else if (!hasKanji) {
        if (HANGUL_ANY_RE.test(word.ruby)) {
          errors.push(`${prefix}.ruby에 한글이 포함되었습니다.`);
        }
        if (word.ruby.includes('[') || word.ruby.includes(']')) {
          errors.push(`${prefix}.ruby: 가나 단어에는 후리가나([읽기])를 넣으면 안 됩니다.`);
        }
        if (typeof word.kanji === 'string' && word.ruby !== word.kanji) {
          errors.push(
            `${prefix}.ruby(${word.ruby})가 kanji(${word.kanji})와 일치하지 않습니다.`
          );
        }
      } else {
        if (HANGUL_ANY_RE.test(word.ruby)) {
          errors.push(`${prefix}.ruby에 한글이 포함되었습니다.`);
        }
        const bare = findBareKanji(word.ruby);
        if (bare.length > 0) {
          errors.push(`${prefix}.ruby에 후리가나가 누락된 한자가 있습니다: ${bare.join('')}`);
        }
        const strippedRuby = stripRubyAndTags(word.ruby);
        if (typeof word.kanji === 'string' && strippedRuby !== word.kanji) {
          errors.push(
            `${prefix}.ruby(${strippedRuby})가 kanji(${word.kanji})와 일치하지 않습니다.`
          );
        }
        errors.push(...detectKoreanPronunciation(word.ruby, `${prefix}.ruby`));
      }

      if (typeof word.meaning_ko !== 'string' || !word.meaning_ko.trim()) {
        errors.push(`${prefix}.meaning_ko가 비어 있습니다.`);
      } else {
        errors.push(...detectKoreanPronunciation(word.meaning_ko, `${prefix}.meaning_ko`));
      }

      if (hasKanji) {
        if (typeof word.shinjitai_note !== 'string' || !word.shinjitai_note.trim()) {
          errors.push(`${prefix}.shinjitai_note가 비어 있습니다.`);
        } else {
          errors.push(
            ...detectKoreanPronunciation(word.shinjitai_note, `${prefix}.shinjitai_note`)
          );
        }
      } else if (word.shinjitai_note !== undefined && word.shinjitai_note !== '') {
        if (typeof word.shinjitai_note !== 'string') {
          errors.push(`${prefix}.shinjitai_note는 문자열이어야 합니다.`);
        } else {
          errors.push(
            ...detectKoreanPronunciation(word.shinjitai_note, `${prefix}.shinjitai_note`)
          );
        }
      }

      if (hasKanji && (requireKanjiDetails || word.kanji_details !== undefined)) {
        const expectedKanjiChars = Array.from(
          new Set(
            typeof word.kanji === 'string'
              ? (word.kanji.match(KANJI_DETAIL_CHAR_RE) ?? [])
              : []
          )
        );
        if (Array.isArray(word.kanji_details) && word.kanji_details.length > 0) {
          const detailByChar = new Map();
          word.kanji_details.forEach((detail, dIdx) => {
            const dPrefix = `${prefix}.kanji_details[${dIdx}]`;
            errors.push(...validateKanjiDetail(detail, dPrefix));
            if (detail && typeof detail === 'object' && typeof detail.char === 'string') {
              if (detailByChar.has(detail.char)) {
                errors.push(`${dPrefix}.char 중복: ${detail.char}`);
              } else {
                detailByChar.set(detail.char, detail);
              }
            }
          });
          for (const ch of expectedKanjiChars) {
            if (!detailByChar.has(ch)) {
              errors.push(`${prefix}.kanji_details에 한자 '${ch}' 항목이 누락되었습니다.`);
            }
          }
        } else if (kanjiDict && typeof kanjiDict === 'object' && !Array.isArray(kanjiDict)) {
          for (const ch of expectedKanjiChars) {
            const shared = kanjiDict[ch];
            if (!shared) {
              errors.push(`${prefix}.kanjiDict['${ch}'] 공용 한자 사전에 항목이 누락되었습니다.`);
            } else {
              errors.push(...validateKanjiDetail(shared, `${prefix}.kanjiDict['${ch}']`));
            }
          }
        } else if (requireKanjiDetails) {
          errors.push(`${prefix}.kanji_details가 누락되었으며 공용 한자 사전 참조도 없습니다.`);
        }
      }

      if (!word.example || typeof word.example !== 'object') {
        errors.push(`${prefix}.example이 객체가 아닙니다.`);
      } else {
        const { jp_ruby: jpRuby, ko } = word.example;
        if (typeof jpRuby !== 'string' || !jpRuby.trim()) {
          errors.push(`${prefix}.example.jp_ruby가 비어 있습니다.`);
        } else {
          if (HANGUL_ANY_RE.test(jpRuby)) {
            errors.push(`${prefix}.example.jp_ruby에 한글이 포함되었습니다.`);
          }
          const bare = findBareKanji(jpRuby);
          if (bare.length > 0) {
            errors.push(
              `${prefix}.example.jp_ruby에 후리가나가 누락된 한자가 있습니다: ${bare.join('')}`
            );
          }
          errors.push(...detectKoreanPronunciation(jpRuby, `${prefix}.example.jp_ruby`));
        }

        if (typeof ko !== 'string' || !ko.trim()) {
          errors.push(`${prefix}.example.ko가 비어 있습니다.`);
        } else {
          errors.push(...detectKoreanPronunciation(ko, `${prefix}.example.ko`));
        }
      }
    });
  }

  const targetQuizCount =
    expectedQuizCount !== null
      ? expectedQuizCount
      : Array.isArray(data.quizzes) && data.quizzes.length === 10
        ? 10
        : 5;
  const minKanjiWords = targetQuizCount === 10 ? 4 : 2;
  const expectedPerType = targetQuizCount / REQUIRED_QUIZ_TYPES.length;

  if (Array.isArray(data.words)) {
    const kanjiWordCount = data.words.filter(
      (w) => w && typeof w.kanji === 'string' && HAS_KANJI_RE.test(w.kanji)
    ).length;
    if (kanjiWordCount < minKanjiWords) {
      errors.push(
        `한자 읽기·표기 퀴즈 출제를 위해 한자가 포함된 단어가 최소 ${minKanjiWords}개 이상 필요합니다. (현재: ${kanjiWordCount})`
      );
    }
  }

  // Validate quizzes
  if (!Array.isArray(data.quizzes) || data.quizzes.length !== targetQuizCount) {
    errors.push(
      expectedQuizCount !== null
        ? `quizzes는 정확히 ${targetQuizCount}문항이어야 합니다. (현재: ${
            Array.isArray(data.quizzes) ? data.quizzes.length : 'not-array'
          })`
        : `quizzes는 정확히 5문항 또는 10문항이어야 합니다. (현재: ${
            Array.isArray(data.quizzes) ? data.quizzes.length : 'not-array'
          })`
    );
  }

  const typeCounts = Object.fromEntries(REQUIRED_QUIZ_TYPES.map((t) => [t, 0]));
  const seenQuizIds = new Set();
  const seenQuizWordIds = new Set();

  if (Array.isArray(data.quizzes)) {
    data.quizzes.forEach((quiz, idx) => {
      const prefix = `quizzes[${idx}]`;
      if (!quiz || typeof quiz !== 'object') {
        errors.push(`${prefix}: 객체가 아닙니다.`);
        return;
      }

      if (typeof quiz.id !== 'number' || !Number.isInteger(quiz.id)) {
        errors.push(`${prefix}.id는 정수여야 합니다.`);
      } else if (seenQuizIds.has(quiz.id)) {
        errors.push(`${prefix}.id 중복: ${quiz.id}`);
      } else {
        seenQuizIds.add(quiz.id);
      }

      if (!REQUIRED_QUIZ_TYPES.includes(quiz.type)) {
        errors.push(`${prefix}.type이 유효하지 않습니다: ${String(quiz.type)}`);
      } else {
        typeCounts[quiz.type] += 1;
      }

      const refWord = wordById.get(quiz.word_id);
      if (!refWord) {
        errors.push(`${prefix}.word_id(${String(quiz.word_id)})가 words에 존재하지 않습니다.`);
      } else {
        if (targetQuizCount === 10) {
          if (seenQuizWordIds.has(quiz.word_id)) {
            errors.push(`${prefix}.word_id 중복(10문항 풀은 단어당 1문항씩 출제): ${quiz.word_id}`);
          } else {
            seenQuizWordIds.add(quiz.word_id);
          }
        }
        if (quiz.targetWord !== refWord.kanji) {
          errors.push(
            `${prefix}.targetWord(${String(quiz.targetWord)})가 word.kanji(${refWord.kanji})와 불일치합니다.`
          );
        }
        if (quiz.targetReading !== refWord.reading) {
          errors.push(
            `${prefix}.targetReading(${String(quiz.targetReading)})가 word.reading(${refWord.reading})과 불일치합니다.`
          );
        }
        if (quiz.targetMeaning !== refWord.meaning_ko) {
          errors.push(
            `${prefix}.targetMeaning(${String(quiz.targetMeaning)})가 word.meaning_ko(${refWord.meaning_ko})와 불일치합니다.`
          );
        }
      }

      const isKanjiQuiz = quiz.type === 'kanji_reading' || quiz.type === 'kanji_writing';
      if (isKanjiQuiz && refWord && !HAS_KANJI_RE.test(refWord.kanji)) {
        errors.push(
          `${prefix}: ${quiz.type} 문항은 한자가 포함된 단어를 대상으로 해야 합니다. (현재: ${refWord.kanji})`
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

        if (/<\/?(?!u\b)[a-z][a-z0-9]*\b[^>]*>/i.test(quiz.prompt_ruby)) {
          errors.push(
            `${prefix}.prompt_ruby: <u> 외의 HTML 태그(<span 등)는 허용되지 않습니다.`
          );
        }

        if (quiz.type === 'kanji_reading') {
          const underlineMatch = quiz.prompt_ruby.match(/<u>([\s\S]*?)<\/u>/);
          if (!underlineMatch) {
            errors.push(`${prefix}.prompt_ruby: kanji_reading 유형은 <u>한자</u> 밑줄이 필요합니다.`);
          } else {
            if (underlineMatch[1].includes('[') || underlineMatch[1].includes(']')) {
              errors.push(
                `${prefix}.prompt_ruby: kanji_reading의 <u>...</u> 안에는 후리가나([읽기])를 넣으면 안 됩니다.`
              );
            }
          }
          const outsideUnderline = quiz.prompt_ruby.replace(/<u>[\s\S]*?<\/u>/g, '');
          const bareOutside = findBareKanji(outsideUnderline);
          if (bareOutside.length > 0) {
            errors.push(
              `${prefix}.prompt_ruby: 밑줄 외 한자에 후리가나가 누락되었습니다: ${bareOutside.join('')}`
            );
          }
        } else {
          if (quiz.type === 'kanji_writing') {
            const underlineMatch = quiz.prompt_ruby.match(/<u>([\s\S]*?)<\/u>/);
            if (!underlineMatch) {
              errors.push(
                `${prefix}.prompt_ruby: kanji_writing 유형은 <u>히라가나</u> 밑줄이 필요합니다.`
              );
            } else if (!PURE_HIRAGANA_RE.test(underlineMatch[1])) {
              errors.push(
                `${prefix}.prompt_ruby: kanji_writing의 <u>...</u> 안은 순수 히라가나여야 합니다. (${underlineMatch[1]})`
              );
            }
          } else if (quiz.type === 'context_usage') {
            if (!/[（(][\s　]*[)）]/.test(quiz.prompt_ruby)) {
              errors.push(
                `${prefix}.prompt_ruby: context_usage 유형은 정답이 비어 있는 빈칸 （　　）이 필요합니다.`
              );
            }
          } else if (quiz.type === 'synonym') {
            if (!/<u>[\s\S]*?<\/u>/.test(quiz.prompt_ruby)) {
              errors.push(
                `${prefix}.prompt_ruby: synonym 유형은 <u>...</u> 밑줄이 필요합니다.`
              );
            }
          }
          const barePrompt = findBareKanji(quiz.prompt_ruby);
          if (barePrompt.length > 0) {
            errors.push(
              `${prefix}.prompt_ruby("${quiz.prompt_ruby}")에 후리가나가 누락된 한자가 있습니다: ${barePrompt.join('')}`
            );
          }
        }
      }

      if (!Array.isArray(quiz.choices) || quiz.choices.length !== 4) {
        errors.push(`${prefix}.choices는 정확히 4개여야 합니다.`);
      } else {
        const uniqueChoices = new Set(quiz.choices);
        if (uniqueChoices.size !== 4) {
          errors.push(
            `${prefix}.choices에 중복된 보기가 있습니다: [${quiz.choices.join(' | ')}] — 중복 보기를 완전히 다른 일본어 단어로 교체하세요.`
          );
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

          if (/<\/?(?!u\b)[a-z][a-z0-9]*\b[^>]*>/i.test(choice)) {
            errors.push(
              `${prefix}.choices[${cIdx}]: <u> 외의 HTML 태그(<span 등)는 허용되지 않습니다.`
            );
          }

          if (quiz.type === 'kanji_reading' && !PURE_HIRAGANA_RE.test(choice)) {
            errors.push(
              `${prefix}.choices[${cIdx}]: kanji_reading 보기는 순수 히라가나여야 합니다. (${choice})`
            );
          } else if (quiz.type === 'kanji_writing') {
            if (choice.includes('[') || choice.includes(']')) {
              errors.push(
                `${prefix}.choices[${cIdx}]: kanji_writing 보기에 후리가나를 넣으면 안 됩니다. (${choice})`
              );
            }
            if (!HAS_KANJI_RE.test(choice)) {
              errors.push(
                `${prefix}.choices[${cIdx}]: kanji_writing 보기는 반드시 한자가 포함되어야 합니다. (현재 히라가나/가나: ${choice})`
              );
            }
          } else if (
            quiz.type === 'context_usage' ||
            quiz.type === 'synonym' ||
            quiz.type === 'grammar_usage'
          ) {
            const bareChoice = findBareKanji(choice);
            if (bareChoice.length > 0) {
              errors.push(
                `${prefix}.choices[${cIdx}]("${choice}")에 후리가나가 누락된 한자가 있습니다: ${bareChoice.join('')}`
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
      } else if (
        Array.isArray(quiz.choices) &&
        quiz.choices.length === 4 &&
        quiz.type === 'kanji_writing' &&
        refWord &&
        quiz.choices[quiz.answer_index] !== refWord.kanji
      ) {
        errors.push(
          `${prefix}.choices[${quiz.answer_index}](${String(quiz.choices[quiz.answer_index])})가 kanji_writing 정답(${refWord.kanji})과 불일치합니다.`
        );
      }

      if (!Array.isArray(quiz.choice_details_ko) || quiz.choice_details_ko.length !== 4) {
        errors.push(`${prefix}.choice_details_ko는 정확히 4개여야 합니다.`);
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
    });
  }

  for (const type of REQUIRED_QUIZ_TYPES) {
    if (typeCounts[type] !== expectedPerType) {
      errors.push(
        `퀴즈 유형 ${type}는 정확히 ${expectedPerType}문항이어야 합니다. (현재: ${typeCounts[type]})`
      );
    }
  }

  return errors;
}

export const THEME_ROTATION_POOL = [
  '전철·교통 이용',
  '직장 업무·일정 관리',
  '병원·건강 관리',
  '쇼핑·결제·환불',
  '식당·음식·요리',
  '주거·이사·생활 시설',
  '감정·성격·대인관계',
  '여행·숙박·관광',
  '학교·시험·학습',
  '뉴스·사회·환경',
  'IT·스마트폰·통신',
  '날씨·계절·재해 대비',
  '취미·여가·문화생활',
  '은행·우체국·행정 절차',
];

export function selectNextTheme(indexData, nextDay) {
  const recentThemes = (indexData?.days ?? [])
    .slice(-10)
    .map((d) => d.theme)
    .filter(Boolean);
  const recentSet = new Set(recentThemes);
  const startIdx = Math.max(0, (nextDay - 1) % THEME_ROTATION_POOL.length);

  for (let offset = 0; offset < THEME_ROTATION_POOL.length; offset++) {
    const candidate = THEME_ROTATION_POOL[(startIdx + offset) % THEME_ROTATION_POOL.length];
    if (!recentSet.has(candidate)) {
      return { recommendedTheme: candidate, recentThemes };
    }
  }

  return {
    recommendedTheme: THEME_ROTATION_POOL[startIdx],
    recentThemes,
  };
}

export function buildPrompt({
  level = 'N3',
  nextDay,
  targetDate,
  studiedWords,
  recommendedTheme = '',
  recentThemes = [],
  previousErrors = [],
  previousCandidate = null,
}) {
  const levelUpper = normalizeLevel(level);
  const levelGuide = LEVEL_GUIDELINES[levelUpper];
  const padded = String(nextDay).padStart(3, '0');
  const themeInstruction = recommendedTheme
    ? `\n   - 이번 회차 권장 테마: **"${recommendedTheme}"** (이 테마와 자연스럽게 연결되는 핵심 JLPT ${levelUpper} 단어 10개를 한 세트로 선정하세요)${
        recentThemes.length > 0
          ? `\n   - 최근 사용된 테마(중복 회피): ${recentThemes.join(', ')}`
          : ''
      }`
    : '';
  const feedbackBlock =
    previousErrors.length > 0
      ? previousCandidate
        ? `\n\n[중요: 부분 수정(Surgical Patch) 모드]
직전 생성 JSON은 대부분 정상이며 아래 ${previousErrors.length}개 항목만 검증에 실패했습니다.
처음부터 새로 만들지 말고, 아래 [직전 생성 JSON]에서 **오류가 지적된 단어(및 해당 단어를 출제한 퀴즈) 또는 중복/오류 보기만 최소한으로 교체**하고, 오류가 없는 나머지 단어·예문·문항은 **절대 건드리지 말고 그대로 유지**하여 전체 JSON을 출력하세요.

[수정이 필요한 검증 실패 항목]
${previousErrors.map((e, i) => `${i + 1}. ${e}`).join('\n')}

[직전 생성 JSON]
${JSON.stringify(previousCandidate, null, 2)}\n`
        : `\n\n[이전 시도 검증 실패 항목 — 반드시 모두 수정해서 다시 출력하세요]\n${previousErrors
            .map((e, i) => `${i + 1}. ${e}`)
            .join('\n')}\n`
      : '';

  return `당신은 JLPT ${levelUpper} 전문 일본어 학습 콘텐츠 제작자입니다.
Day ${nextDay} (${targetDate}) 학습용 JSON 데이터 1개를 생성하세요.

[레벨 난이도 가이드 (${levelUpper})]
- ${levelGuide}

[필수 규칙 — 단 하나도 위반 금지]
1. 출력은 오직 순수 JSON 객체 하나만 반환합니다. 마크다운 코드펜스(\`\`\`)나 추가 설명 금지.
2. 아래 기존 학습 단어 목록과 **단 한 단어도 중복되지 않는** 실용적인 JLPT ${levelUpper} 핵심 단어 10개(레벨에 맞는 한자 단어 + 카타카나·히라가나 필수 단어 조합)를 하나의 일관된 생활/직장/사회 테마로 선정하세요:${themeInstruction}
${studiedWords.join(', ')}
3. **한글 발음 표기 절대 금지**: 일본어 발음을 한글(예: 아리가또, 타베루, 발음: 카이삿츠)로 절대 적지 마세요. 읽기는 반드시 가나/후리가나로만 표기하세요.
4. **후리가나 표기 규칙**:
   - 모든 한자에는 \`漢[かん]字[じ]\` 형태(한자 바로 뒤 대괄호 히라가나)로 후리가나를 붙입니다. 숙자훈은 \`大人[おとな]\`, \`明日[あした]\`처럼 묶어서 표기합니다.
   - 순수 카타카나·히라가나 단어(한자 미포함)는 \`ruby\`를 \`kanji\`와 똑같이 적고(후리가나 \`[...]\` 금지), \`shinjitai_note\`는 빈 문자열 \`""\`, \`kanji_details\`는 빈 배열 \`[]\`로 둡니다.
   - 기본 동사·명사(\`話[はな]す\`, \`聞[き]く\`, \`行[い]く\`, \`見[み]る\`, \`今[いま]\`, \`何[なに]\`, \`決[き]める\`, \`考[かんが]える\`, \`調[しら]べる\`)에도 빠짐없이 \`[후리가나]\`를 붙입니다.
   - \`kanji\`와 \`ruby\`의 오쿠리가나는 반드시 정확히 일치시킵니다. (예: \`kanji: "締切"\`이면 \`ruby: "締[しめ]切[きり]"\`, \`kanji: "締切り"\`이면 \`ruby: "締[しめ]切[き]り"\`)
   - 예외 1: \`kanji_reading\` 문항의 \`prompt_ruby\` 안 \`<u>...</u>\` 대상 한자에는 절대 \`[읽기]\`를 넣지 마세요 (정답 노출 방지). 밑줄 바깥의 다른 한자에는 모두 후리가나를 붙입니다.
   - 예외 2: \`kanji_writing\` 문항의 \`choices\`(4개 한자 보기)에는 후리가나를 넣지 마세요.
   - \`example.jp_ruby\`와 \`prompt_ruby\`에는 한글을 절대 넣지 마세요.
5. **신자체·어원 포인트 및 한자별 구성 원리(\`kanji_details\`)**:
   - **한자가 포함된 단어**만 \`shinjitai_note\`와 \`kanji_details\`를 작성합니다. (순수 카타카나·히라가나 단어는 \`shinjitai_note: ""\`, \`kanji_details: []\`)
   - \`shinjitai_note\`에는 단어 전체의 신자체/구자체 비교 또는 부수·어원 포인트를 한국어로 명확히 적습니다(일본어 한글 발음 표기 금지).
   - \`kanji_details\`에는 \`word.kanji\`에 포함된 **모든 고유 한자**(가나·반복 부호 \`々\` 제외)마다 아래 항목을 반드시 채웁니다:
     - \`char\`: 단일 한자 (예: \`"学"\`)
     - \`hun_eum\`: 한국어 한자 훈음 (예: \`"배울 학"\`)
     - \`radical\`: 부수 표기와 명칭 (예: \`"子(아들 자)"\`)
     - \`formation\`: 육서 구성 원리 — 반드시 \`"상형자"\`, \`"지사자"\`, \`"회의자"\`, \`"형성자"\` 중 하나
     - \`breakdown\`: 의부(뜻 부분)/성부(소리 부분) 또는 자원 분해 설명(일본어 발음을 한글로 표기 절대 금지)
     - \`shinjitai\`: 신자체/구자체 비교 정보(해당하는 한자만 선택 기재, 예: \`"신자체 (구자체: 學)"\`)
6. **퀴즈 5문항 구성 (정확히 5문항, 5대 유형 각 1문항씩! 4개 \`choices\`는 반드시 서로 다른 4개의 값이며 일본어만 사용)**:
   - 모든 예문·지문·보기의 나머지 단어와 문법도 반드시 **실제 JLPT ${levelUpper} 시험 난이도**에 맞추세요(타깃 단어보다 어려운 상위 급수 어휘 금지).
   - \`kanji_reading\` (1문항, **한자 단어 필수**): 밑줄 한자에 후리가나 없음, \`choices\`는 **서로 다른 순수 히라가나** 4개(한글 절대 금지!)
     예) \`prompt_ruby\`: \`"駅[えき]の<u>改札</u>を通[とお]りました。"\`, \`choices\`: \`["かいさつ", "かいさっ", "がくさつ", "かいしゅ"]\`
   - \`kanji_writing\` (1문항, **한자 단어 필수**): 반드시 \`<u>순수히라가나</u>\` 태그 사용, \`choices\`는 **서로 다른 한자 4개**(후리가나 없음)
     예) \`prompt_ruby\`: \`"電[でん]車[しゃ]の<u>ちえん</u>が続[つづ]いています。"\`, \`choices\`: \`["遅延", "地延", "遅縁", "知延"]\`
   - \`context_usage\` (1문항, 한자 또는 카타카나·히라가나 단어 가능): \`（　　）\` 빈칸 문맥 규정, 모든 한자에 후리가나 필수
     예) \`prompt_ruby\`: \`"先[さき]に（　　）を済[す]ませました。"\`, \`choices\`: \`["調[ちょう]整[せい]", "提[てい]案[あん]", "実[じっ]行[こう]", "誤[ご]解[かい]"]\`
   - \`synonym\` (1문항, 한자 또는 카타카나·히라가나 단어 가능): \`<u>...</u>\` 유의어/바꿔쓰기, 모든 한자에 후리가나 필수
     예) \`prompt_ruby\`: \`"<u>開[かい]始[し]</u>します。"\`, \`choices\`: \`["始[はじ]める", "終[お]わる", "止[と]める", "変[か]える"]\`
   - \`grammar_usage\` (1문항, 한자 또는 카타카나·히라가나 단어 가능): 제시어가 바르게 쓰인 예문 고르기, 모든 한자에 후리가나 필수
     예) \`prompt_ruby\`: \`"【 <u>提[てい]案[あん]</u> 】"\`, \`choices\`: 각 예문 안 모든 한자에 후리가나 필수

[JSON 스키마]
{
  "day": ${nextDay},
  "date": "${targetDate}",
  "title": "JLPT ${levelUpper} Day ${nextDay} 복습 퀴즈",
  "theme": "${recommendedTheme || '한국어 테마명'}",
  "words": [
    {
      "id": "day${padded}-w01",
      "kanji": "한자단어",
      "ruby": "漢[かん]字[じ]...",
      "reading": "순수히라가나",
      "meaning_ko": "한국어 뜻",
      "shinjitai_note": "신자체/구자체 비교 또는 부수·어원 설명",
      "kanji_details": [
        {
          "char": "漢",
          "hun_eum": "한나라 한",
          "radical": "氵(삼수변)",
          "formation": "형성자",
          "breakdown": "의부 氵(물·강) + 성부 𦰩(음 요소)가 결합해 한수(漢水)에서 비롯된 글자",
          "shinjitai": "신자체 (구자체: 漢)"
        }
      ],
      "example": {
        "jp_ruby": "자연스러운 실전 일본어 예문(모든 한자에 후리가나).",
        "ko": "한국어 해석"
      }
    }
  ],
  "quizzes": [
    {
      "id": 1,
      "type": "kanji_reading | kanji_writing | context_usage | synonym | grammar_usage",
      "word_id": "day${padded}-w01",
      "targetWord": "words[i].kanji와 정확히 동일",
      "targetReading": "words[i].reading과 정확히 동일",
      "targetMeaning": "words[i].meaning_ko와 정확히 동일",
      "instruction_ko": "한국어 문제 지시문",
      "prompt_ruby": "문제 지문",
      "translation_ko": "한국어 번역",
      "choices": ["보기1", "보기2", "보기3", "보기4"],
      "answer_index": 0,
      "explanation_ko": "핵심 해설(한자에는 가능하면 후리가나 표기, 한글 발음 금지)",
      "choice_details_ko": ["보기1 해설", "보기2 해설", "보기3 해설", "보기4 해설"]
    }
  ]
}${feedbackBlock}`;
}

const RETRIABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const DEFAULT_FALLBACK_MODELS = ['gemini-3.5-flash'];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function buildModelChain(primaryModel) {
  const extra = (process.env.GEMINI_FALLBACK_MODELS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const candidates = [primaryModel, ...(extra.length ? extra : DEFAULT_FALLBACK_MODELS)];
  return Array.from(new Set(candidates.filter((m) => m && m !== 'gemini-2.5-flash')));
}

export async function callGeminiJson({
  apiKey,
  model,
  prompt,
  responseSchema,
  temperature = 0.5,
  fetchImpl = fetch,
  backoffBaseMs = 4000,
  retriesPerModel = 3,
}) {
  const models = buildModelChain(model);
  let lastError = null;

  for (const currentModel of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      currentModel
    )}:generateContent`;

    for (let tryIdx = 1; tryIdx <= retriesPerModel; tryIdx++) {
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              ...(responseSchema ? { responseSchema } : {}),
              temperature,
            },
          }),
        });
      } catch (netErr) {
        lastError = netErr instanceof Error ? netErr : new Error(String(netErr));
        if (tryIdx < retriesPerModel) {
          const waitMs = backoffBaseMs * 2 ** (tryIdx - 1) + Math.floor(Math.random() * 600);
          console.warn(
            `  Network error on ${currentModel} (${lastError.message}) — waiting ${(
              waitMs / 1000
            ).toFixed(1)}s before retry (${tryIdx}/${retriesPerModel})...`
          );
          await sleep(waitMs);
          continue;
        }
        break;
      }

      if (!response.ok) {
        const errText = await response.text();
        lastError = new Error(
          `Gemini API HTTP ${response.status} (${currentModel}): ${errText.slice(0, 500)}`
        );

        if (response.status === 404) {
          console.warn(`  Model ${currentModel} returned 404 — switching to fallback model.`);
          break;
        }

        if (RETRIABLE_HTTP_STATUSES.has(response.status)) {
          if (tryIdx < retriesPerModel) {
            const waitMs = backoffBaseMs * 2 ** (tryIdx - 1) + Math.floor(Math.random() * 600);
            console.warn(
              `  HTTP ${response.status} on ${currentModel} — waiting ${(
                waitMs / 1000
              ).toFixed(1)}s before retry (${tryIdx}/${retriesPerModel})...`
            );
            await sleep(waitMs);
            continue;
          }
          console.warn(
            `  Model ${currentModel} remained unavailable (HTTP ${response.status}) — trying next fallback model.`
          );
          break;
        }

        // Non-retriable 4xx (e.g. invalid API key 401/403 or bad schema 400)
        throw lastError;
      }

      const payload = await response.json();
      const rawText = payload?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim();

      if (!rawText) {
        throw new Error(`Gemini API 응답에서 텍스트 콘텐츠를 찾지 못했습니다. (${currentModel})`);
      }

      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      if (currentModel !== model) {
        console.log(`  Succeeded using fallback model: ${currentModel}`);
      }
      return JSON.parse(cleaned);
    }
  }

  throw lastError ?? new Error('모든 Gemini 모델 호출에 실패했습니다.');
}

async function callGemini({ apiKey, model, prompt }) {
  return callGeminiJson({
    apiKey,
    model,
    prompt,
    responseSchema: DAILY_RESPONSE_SCHEMA,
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
  const args = {
    level: null,
    validateOnly: null,
    dryRun: false,
    force: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--level') {
      args.level = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--validate-only') {
      args.validateOnly = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--force') {
      args.force = true;
    }
  }
  return args;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const inferredLevel = args.validateOnly ? inferLevelFromFilePath(args.validateOnly) : null;
  const level = normalizeLevel(args.level || inferredLevel || process.env.JLPT_LEVEL || 'N3');
  const { levelLower, dataDir, indexPath } = getLevelPaths(level);

  const indexData = await readJsonFile(indexPath, {
    latestDay: 0,
    days: [],
    studiedWords: [],
  });

  if (args.validateOnly !== null) {
    if (!args.validateOnly) {
      console.error('Error: --validate-only requires a file path.');
      process.exit(1);
    }
    const targetPath = path.resolve(ROOT_DIR, args.validateOnly);
    const dayData = await readJsonFile(targetPath);
    const alreadyInIndex = indexData.days.some((d) => d.day === dayData.day);
    const allowSelfWords = alreadyInIndex
      ? new Set((dayData.words ?? []).map((w) => w.kanji))
      : new Set();

    const errors = validateDayData(dayData, {
      studiedWords: indexData.studiedWords ?? [],
      allowSelfWords,
    });

    if (errors.length > 0) {
      console.error(`Validation FAILED for [${level}] ${args.validateOnly} (${errors.length} error(s)):`);
      errors.forEach((err) => console.error(`  - ${err}`));
      process.exit(1);
    }
    console.log(
      `Validation PASSED: [${level}] ${args.validateOnly} (Day ${dayData.day}, ${dayData.words.length} words, ${dayData.quizzes.length} quizzes)`
    );
    return;
  }

  const targetDate = process.env.TARGET_DATE?.trim() || getKstDateString();
  const rawModel = process.env.GEMINI_MODEL?.trim();
  const model =
    !rawModel || rawModel === 'gemini-2.5-flash'
      ? 'gemini-3.5-flash-lite'
      : rawModel;
  const maxRetries = Math.max(1, Number.parseInt(process.env.MAX_RETRIES ?? '5', 10) || 5);

  const existingForDate = indexData.days.find((d) => d.date === targetDate);
  if (existingForDate && !args.force) {
    console.log(
      `[${level}] Already generated for ${targetDate} (Day ${existingForDate.day}: ${existingForDate.file}). Skipping.`
    );
    return;
  }

  const nextDay = (indexData.latestDay || 0) + 1;
  const paddedDay = String(nextDay).padStart(3, '0');
  const relativeFile = `data/${levelLower}/day-${paddedDay}.json`;
  const outputPath = path.join(dataDir, `day-${paddedDay}.json`);
  const studiedWords = Array.isArray(indexData.studiedWords) ? indexData.studiedWords : [];
  const { recommendedTheme, recentThemes } = selectNextTheme(indexData, nextDay);

  if (args.dryRun) {
    console.log(`[DRY RUN] Daily generation plan (${level}):`);
    console.log(`  - level: ${level}`);
    console.log(`  - nextDay: ${nextDay}`);
    console.log(`  - targetDate (KST): ${targetDate}`);
    console.log(`  - recommendedTheme: ${recommendedTheme}`);
    console.log(`  - recentThemes: [${recentThemes.join(', ')}]`);
    console.log(`  - model: ${model}`);
    console.log(`  - outputPath: public/${relativeFile}`);
    console.log(`  - excluded studiedWords: ${studiedWords.length}`);
    console.log(`  - maxRetries: ${maxRetries}`);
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
      `[${level}] [Attempt ${attempt}/${maxRetries}] Generating Day ${nextDay} (${targetDate}) using ${model}...`
    );
    const prompt = buildPrompt({
      level,
      nextDay,
      targetDate,
      studiedWords,
      recommendedTheme,
      recentThemes,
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

    const normalized = await normalizeDayData(candidate, {
      studiedWordsSet: new Set(studiedWords),
      nextDay,
    });

    const errors = validateDayData(normalized, {
      expectedDay: nextDay,
      expectedDate: targetDate,
      studiedWords,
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
    console.error(`[${level}] Failed to generate valid content after ${maxRetries} attempts.`);
    process.exit(1);
  }

  // Write day file and update index.json
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(validData, null, 2)}\n`, 'utf8');

  const updatedStudiedSet = new Set(studiedWords);
  for (const w of validData.words) {
    updatedStudiedSet.add(w.kanji);
  }

  const updatedIndex = {
    latestDay: nextDay,
    days: [
      ...indexData.days,
      {
        day: nextDay,
        date: targetDate,
        file: relativeFile,
        theme: validData.theme,
        wordCount: validData.words.length,
        quizCount: validData.quizzes.length,
      },
    ],
    studiedWords: Array.from(updatedStudiedSet),
  };

  await fs.writeFile(indexPath, `${JSON.stringify(updatedIndex, null, 2)}\n`, 'utf8');
  console.log(
    `Saved public/${relativeFile} and updated public/data/${levelLower}/index.json (total studiedWords: ${updatedIndex.studiedWords.length}).`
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
