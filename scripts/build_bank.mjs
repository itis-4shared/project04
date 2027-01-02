import fs from 'node:fs/promises';
import path from 'node:path';
import { alignSurfaceAndReading } from './auto_furigana.mjs';
import {
  LEVEL_GUIDELINES,
  buildModelChain,
  getKstDateString,
  normalizeDayData,
  selectNextTheme,
  validateDayData,
  validateKanjiDetail,
} from './generate_daily.mjs';
import { buildVocabMaps, repairDayQuizzesInPlace } from './repair_quizzes.mjs';

const ROOT_DIR = process.cwd();
const PUBLIC_DATA_DIR = path.join(ROOT_DIR, 'public', 'data');
const MASTER_DIR = path.join(ROOT_DIR, 'scripts', 'master-vocab');
const KANJI_DICT_PATH = path.join(PUBLIC_DATA_DIR, 'kanji-dict.json');

const ALL_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];
const KANJI_DETAIL_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/g;
const VALID_KANJI_FORMATIONS = ['상형자', '지사자', '회의자', '형성자'];
const REQUIRED_QUIZ_TYPES = [
  'kanji_reading',
  'kanji_writing',
  'context_usage',
  'synonym',
  'grammar_usage',
];
const RETRIABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);

class QuotaExhaustedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QuotaExhaustedError';
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  let raw;
  try {
    raw = await fs.readFile(envPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    throw err;
  }

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function parseArgs(argv) {
  const args = {
    levels: [...ALL_LEVELS],
    maxDays: Infinity,
    maxMinutes: Infinity,
    dryRun: false,
    validateAll: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--levels' && argv[i + 1]) {
      args.levels = argv[i + 1]
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => ALL_LEVELS.includes(s));
      i += 1;
    } else if (arg === '--max-days' && argv[i + 1]) {
      const n = Number.parseInt(argv[i + 1], 10);
      args.maxDays = Number.isFinite(n) && n > 0 ? n : Infinity;
      i += 1;
    } else if (arg === '--max-minutes' && argv[i + 1]) {
      const n = Number.parseFloat(argv[i + 1]);
      args.maxMinutes = Number.isFinite(n) && n > 0 ? n : Infinity;
      i += 1;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--validate-all') {
      args.validateAll = true;
    }
  }
  return args;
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

async function saveKanjiDict(dict) {
  const sorted = {};
  for (const ch of Object.keys(dict).sort((a, b) => a.codePointAt(0) - b.codePointAt(0))) {
    sorted[ch] = dict[ch];
  }
  await fs.mkdir(PUBLIC_DATA_DIR, { recursive: true });
  await fs.writeFile(KANJI_DICT_PATH, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
}

function extractMissingKanji(words, kanjiDict) {
  const missing = new Set();
  for (const w of words) {
    const chars = String(w.kanji ?? '').match(KANJI_DETAIL_CHAR_RE) ?? [];
    for (const ch of chars) {
      if (!kanjiDict[ch]) missing.add(ch);
    }
  }
  return Array.from(missing);
}

function assignQuizSlots(words) {
  const readingCounts = new Map();
  for (const w of words) {
    readingCounts.set(w.reading, (readingCounts.get(w.reading) ?? 0) + 1);
  }

  const kanjiIndices = [];
  const otherIndices = [];
  words.forEach((w, idx) => {
    if (w.isKanji) kanjiIndices.push(idx);
    else otherIndices.push(idx);
  });

  if (kanjiIndices.length < 4) {
    throw new Error(`Batch has fewer than 4 Kanji words (${kanjiIndices.length}).`);
  }

  // Prefer unique-reading Kanji words for kanji_reading / kanji_writing to avoid homophone collisions
  kanjiIndices.sort((a, b) => {
    const aDup = (readingCounts.get(words[a].reading) ?? 1) > 1 ? 1 : 0;
    const bDup = (readingCounts.get(words[b].reading) ?? 1) > 1 ? 1 : 0;
    return aDup - bDup;
  });

  const slots = new Array(words.length).fill(null);
  slots[kanjiIndices[0]] = 'kanji_reading';
  slots[kanjiIndices[1]] = 'kanji_reading';
  slots[kanjiIndices[2]] = 'kanji_writing';
  slots[kanjiIndices[3]] = 'kanji_writing';

  const remainingTypes = [
    'context_usage',
    'context_usage',
    'synonym',
    'synonym',
    'grammar_usage',
    'grammar_usage',
  ];
  const remainingIndices = [...kanjiIndices.slice(4), ...otherIndices];
  remainingIndices.forEach((wordIdx, i) => {
    slots[wordIdx] = remainingTypes[i];
  });
  return slots;
}

const KANJI_DICT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['items'],
  properties: {
    items: {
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
  },
};

const ITEM_BANK_RESPONSE_SCHEMA = {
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
        required: ['id', 'kanji', 'ruby', 'reading', 'meaning_ko', 'shinjitai_note', 'example'],
        properties: {
          id: { type: 'STRING' },
          kanji: { type: 'STRING' },
          ruby: { type: 'STRING' },
          reading: { type: 'STRING' },
          meaning_ko: { type: 'STRING' },
          shinjitai_note: { type: 'STRING' },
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

function isDailyQuotaMessage(errText) {
  return /PerDay|requests per day|GenerateRequestsPerDay|daily limit|quota exceeded.*day/i.test(
    errText
  );
}

async function callGeminiQuotaAware({
  apiKey,
  model,
  prompt,
  responseSchema,
  temperature = 0.4,
}) {
  const models = buildModelChain(model);
  let lastError = null;
  let allHit429 = models.length > 0;

  for (const currentModel of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      currentModel
    )}:generateContent`;

    let modelHit429 = false;
    for (let tryIdx = 1; tryIdx <= 4; tryIdx++) {
      let response;
      try {
        response = await fetch(url, {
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
        allHit429 = false;
        lastError = netErr instanceof Error ? netErr : new Error(String(netErr));
        if (tryIdx < 4) {
          const waitMs = 6000 * 2 ** (tryIdx - 1);
          console.warn(
            `  Network error on ${currentModel} (${lastError.message}) — waiting ${waitMs / 1000}s...`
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

        if (response.status === 429) {
          modelHit429 = true;
          if (isDailyQuotaMessage(errText)) {
            console.warn(`  Daily quota exhausted on ${currentModel} — trying next fallback model.`);
            break;
          }
          if (tryIdx < 4) {
            const waitMs = 6000 * 2 ** (tryIdx - 1);
            console.warn(
              `  HTTP 429 on ${currentModel} — waiting ${waitMs / 1000}s before retry (${tryIdx}/4)...`
            );
            await sleep(waitMs);
            continue;
          }
          console.warn(`  Model ${currentModel} remained rate-limited (429) — switching fallback.`);
          break;
        }

        allHit429 = false;
        if (response.status === 404) {
          console.warn(`  Model ${currentModel} returned 404 — switching fallback.`);
          break;
        }

        if (RETRIABLE_HTTP_STATUSES.has(response.status)) {
          if (tryIdx < 4) {
            const waitMs = 6000 * 2 ** (tryIdx - 1);
            console.warn(
              `  HTTP ${response.status} on ${currentModel} — waiting ${waitMs / 1000}s before retry (${tryIdx}/4)...`
            );
            await sleep(waitMs);
            continue;
          }
          break;
        }

        throw lastError;
      }

      allHit429 = false;
      const payload = await response.json();
      const rawText = payload?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim();

      if (!rawText) {
        throw new Error(`Empty response text from ${currentModel}`);
      }

      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      return JSON.parse(cleaned);
    }

    if (!modelHit429) {
      allHit429 = false;
    }
  }

  if (allHit429) {
    throw new QuotaExhaustedError(
      lastError?.message ?? 'All Gemini models hit HTTP 429 quota limit.'
    );
  }

  throw lastError ?? new Error('모든 Gemini 모델 호출에 실패했습니다.');
}

function buildKanjiDictPrompt(chars) {
  return `당신은 한자학(육서·부수·신자체) 전문가입니다.
아래 일본어 상용한자 목록(${chars.length}자)에 대해 각각의 한국어 학습용 상세 정보를 JSON으로 작성하세요.

대상 한자: ${chars.join(', ')}

[필수 규칙]
1. 순수 JSON 객체 \`{ "items": [...] }\`만 반환합니다.
2. 대상 한자 ${chars.length}자 모두 빠짐없이 포함하세요(\`char\`는 단일 한자).
3. \`hun_eum\`: 한국어 한자 훈음 (예: "배울 학")
4. \`radical\`: 부수 표기와 한국어 명칭 (예: "子(아들 자)")
5. \`formation\`: 반드시 "상형자", "지사자", "회의자", "형성자" 중 하나만 사용
6. \`breakdown\`: 의부(뜻 부분)/성부(소리 부분) 또는 자원 분해 설명. **일본어 발음을 한글로 표기 절대 금지**
7. \`shinjitai\`: 신자체/구자체 비교가 있는 경우에만 간결히 기재 (예: "신자체 (구자체: 學)"). 해당 없으면 생략.`;
}

function buildItemBankPrompt({
  level,
  nextDay,
  targetDate,
  theme,
  preparedWords,
  previousErrors = [],
  previousCandidate = null,
}) {
  const levelGuide = LEVEL_GUIDELINES[level];
  const specLines = preparedWords.map(
    (w, i) =>
      `${i + 1}. id="${w.id}" | kanji="${w.kanji}" | reading="${w.reading}" | ruby_hint="${w.rubyHint}" | type="${w.isKanji ? '한자어' : '순수 가나어'}" | quiz_slot="${w.quizType}"${w.glossEn ? ` | ref_en="${w.glossEn}"` : ''}`
  );

  const feedbackBlock =
    previousErrors.length > 0 && previousCandidate
      ? `\n\n[부분 수정(Surgical Patch) 모드]
직전 JSON에서 아래 ${previousErrors.length}개 항목만 검증에 실패했습니다.
오류가 지적된 필드·문항만 최소한으로 수정하고 정상인 나머지 단어·예문·문항은 그대로 유지해 전체 JSON을 출력하세요.

[수정 필요 항목]
${previousErrors.map((e, i) => `${i + 1}. ${e}`).join('\n')}

[직전 JSON]
${JSON.stringify(previousCandidate, null, 2)}\n`
      : '';

  return `당신은 JLPT ${level} 전문 일본어 학습 콘텐츠 제작자입니다.
사전 확정된 마스터 어휘 10개로 **Day ${nextDay} (${targetDate}) Item-Bank JSON(10단어 + 단어별 1문항씩 총 10문항)**을 작성하세요.

[레벨 난이도 가이드 (${level})]
- ${levelGuide}

[고정 마스터 어휘 10개 및 배정 퀴즈 유형 — id/kanji/reading/quiz_slot 절대 변경 금지!]
${specLines.join('\n')}

[필수 규칙]
1. 순수 JSON 객체 하나만 반환합니다. \`kanji_details\` 필드는 공용 한자 사전에 따로 저장하므로 출력에 포함하지 마세요.
2. **한글 발음 표기 절대 금지**: 일본어 발음을 한글로 적지 마세요(예: "아리가또", "타베루" 금지). 특히 카타카나 외래어 뒤에 한글 외래어를 바로 괄호로 붙이는 패턴(예: \`アルバイト(아르바이트)\`)도 금지합니다. 대신 \`'아르바이트'를 뜻하는 アルバイト\`처럼 자연스럽게 풀어 쓰세요.
3. **후리가나 표기 규칙**:
   - 한자 포함 단어는 모든 한자에 \`漢[かん]字[じ]\` 형식으로 후리가나를 붙이고, \`ruby\`의 오쿠리가나는 \`kanji\`와 정확히 일치시키며, **\`shinjitai_note\`를 한자 단어마다 절대 비우지 말고 한국어로 간결히 작성하세요**.
   - 순수 카타카나·히라가나 단어는 \`ruby\`를 \`kanji\`와 똑같이 적고(\`[...]\` 금지), \`shinjitai_note\`는 빈 문자열 \`""\`로 둡니다.
   - \`example.jp_ruby\`, \`prompt_ruby\`, \`choices\`에는 **한글(가~힣, ㄱ~ㅎ)을 단 1글자도 넣지 마세요**. (중국어 간체자 혼입 금지! 한국어는 \`ko\`, \`meaning_ko\`, \`shinjitai_note\`, \`instruction_ko\`, \`translation_ko\`, \`explanation_ko\`, \`choice_details_ko\`에만 작성)
   - 모든 문항의 4개 \`choices\`는 **반드시 서로 다른 4개의 값**이어야 합니다(중복 보기 절대 금지!).
   - \`kanji_reading\`: \`prompt_ruby\`의 \`<u>한자</u>\` 안에 후리가나 금지. \`choices\` 4개는 **100% 순수 히라가나만 사용**하세요(예: \`おんなの人\`처럼 한자를 절대 섞지 말고 \`おんなのひと\`로 작성).
   - \`kanji_writing\`: \`prompt_ruby\`의 \`<u>순수히라가나</u>\` 사용. \`choices\` 4개는 **반드시 한자가 포함된 서로 다른 4개 단어**(후리가나 금지, 히라가나 보기 절대 금지!, 정답 보기는 반드시 \`targetWord\`와 정확히 일치 — 예: \`targetWord="愛情"\` → \`choices=["友情","愛情","表情","感情"]\`).
   - \`context_usage\`: 반드시 정답 단어를 비워 둔 빈칸 \`（　　）\`만 넣으세요(밑줄로 정답 노출 금지!). HTML 태그는 \`<u>\`만 허용(\`<span class="ruby">\` 금지). \`prompt_ruby\`와 \`choices\` 모두 한자에 후리가나 필수.
   - \`synonym\`: 반드시 \`<u>...</u>\` 밑줄로 대상 표현을 표시하세요. \`prompt_ruby\`와 \`choices\` 모두 한자에 후리가나 필수.
   - \`grammar_usage\`: \`【 <u>...</u> 】\` 제시어가 바르게 쓰인 예문 선택. \`choices\` 내 모든 한자에 후리가나 필수.
4. **10문항 풀 규칙**:
   - 정확히 10문항(\`id\`: 1~10).
   - 위 마스터 어휘 10개가 각각 **정확히 1문항씩** 배정된 \`quiz_slot\` 유형으로 출제되어야 합니다(5대 유형 × 각 2문항).
   - 모든 보조 어휘·문법·보기도 실제 JLPT ${level} 난이도 범위 내에서 자연스럽게 작성하세요.

[JSON 출력 스키마]
- day: ${nextDay}
- date: "${targetDate}"
- title: "JLPT ${level} Day ${nextDay} 복습 퀴즈"
- theme: "${theme}" (또는 10단어를 아우르는 간결한 한국어 테마명)
- words: 10개 ({ id, kanji, ruby, reading, meaning_ko, shinjitai_note, example: { jp_ruby, ko } })
- quizzes: 10개 ({ id, type, word_id, targetWord, targetReading, targetMeaning, instruction_ko, prompt_ruby, translation_ko, choices, answer_index, explanation_ko, choice_details_ko })${feedbackBlock}`;
}

async function validateAll() {
  console.log('=== Validating shared kanji-dict.json and all JLPT level data ===');
  const kanjiDict = await readJsonFile(KANJI_DICT_PATH, null);
  let totalErrors = 0;
  let totalDays = 0;

  if (!kanjiDict || typeof kanjiDict !== 'object' || Array.isArray(kanjiDict)) {
    console.error('FAILED: public/data/kanji-dict.json is missing or invalid.');
    process.exit(1);
  }

  const kanjiKeys = Object.keys(kanjiDict);
  for (const ch of kanjiKeys) {
    const entry = kanjiDict[ch];
    const errs = validateKanjiDetail(entry, `kanji-dict['${ch}']`);
    if (entry?.char !== ch) {
      errs.push(`kanji-dict['${ch}']: key와 char(${String(entry?.char)})가 불일치합니다.`);
    }
    if (errs.length > 0) {
      totalErrors += errs.length;
      errs.forEach((e) => console.error(`  - ${e}`));
    }
  }
  console.log(`kanji-dict.json: ${kanjiKeys.length} kanji checked.`);

  for (const level of ALL_LEVELS) {
    const levelLower = level.toLowerCase();
    const indexPath = path.join(PUBLIC_DATA_DIR, levelLower, 'index.json');
    const indexData = await readJsonFile(indexPath, null);
    if (!indexData) {
      console.error(`FAILED: ${indexPath} missing.`);
      totalErrors += 1;
      continue;
    }

    const days = Array.isArray(indexData.days) ? indexData.days : [];
    let levelErrors = 0;
    for (const entry of days) {
      totalDays += 1;
      const dayPath = path.join(ROOT_DIR, 'public', entry.file);
      const dayData = await readJsonFile(dayPath, null);
      if (!dayData) {
        console.error(`  - [${level}] Missing file: ${entry.file}`);
        levelErrors += 1;
        continue;
      }
      const allowSelfWords = new Set((dayData.words ?? []).map((w) => w.kanji));
      const errs = validateDayData(dayData, {
        studiedWords: indexData.studiedWords ?? [],
        allowSelfWords,
        requireKanjiDetails: true,
        kanjiDict,
      });
      if (errs.length > 0) {
        levelErrors += errs.length;
        console.error(`  - [${level}] ${entry.file} (${errs.length} error(s)):`);
        errs.forEach((e) => console.error(`      * ${e}`));
      }
    }
    totalErrors += levelErrors;
    console.log(
      `  [${level}] ${days.length} day(s), ${(indexData.studiedWords ?? []).length} studiedWords — ${
        levelErrors === 0 ? 'OK' : `${levelErrors} error(s)`
      }`
    );
  }

  if (totalErrors > 0) {
    console.error(`\nValidation FAILED with ${totalErrors} total error(s).`);
    process.exit(1);
  }
  console.log(`\nValidation PASSED: ${kanjiKeys.length} kanji, ${totalDays} day file(s), 0 errors.`);
}

async function runDryRun(levels, kanjiDict) {
  console.log('[DRY RUN] Vocab Item-Bank build status:');
  const rows = [];
  for (const level of levels) {
    const levelLower = level.toLowerCase();
    const indexPath = path.join(PUBLIC_DATA_DIR, levelLower, 'index.json');
    const masterPath = path.join(MASTER_DIR, `${levelLower}.json`);
    const indexData = await readJsonFile(indexPath, { latestDay: 0, days: [], studiedWords: [] });
    const masterData = await readJsonFile(masterPath, { words: [] });
    const studiedSet = new Set(indexData.studiedWords ?? []);
    const remaining = (masterData.words ?? []).filter((w) => !studiedSet.has(w.kanji));
    const nextBatch = remaining.slice(0, 10);
    const missingKanjiNext = extractMissingKanji(nextBatch, kanjiDict);

    rows.push({
      level,
      latestDay: indexData.latestDay || 0,
      remainingWords: remaining.length,
      remainingDays: Math.floor(remaining.length / 10),
      nextBatchKanji: nextBatch.filter((w) => w.isKanji).length,
      nextBatchMissingKanjiDict: missingKanjiNext.length,
    });
  }
  console.table(rows);
}

async function main() {
  await loadDotEnv();
  const args = parseArgs(process.argv.slice(2));

  if (args.validateAll) {
    await validateAll();
    return;
  }

  const kanjiDict = await readJsonFile(KANJI_DICT_PATH, {});

  if (args.dryRun) {
    await runDryRun(args.levels, kanjiDict);
    return;
  }

  const apiKey =
    process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEY_2?.trim();
  if (!apiKey) {
    console.error(
      'Error: GEMINI_API_KEY (or GEMINI_API_KEY_2) environment variable is required.'
    );
    process.exit(1);
  }

  const rawModel = process.env.GEMINI_MODEL?.trim();
  const model =
    !rawModel || rawModel === 'gemini-2.5-flash' ? 'gemini-3.5-flash-lite' : rawModel;
  const targetDate = process.env.TARGET_DATE?.trim() || getKstDateString();

  const vocabMaps = await buildVocabMaps();
  const startedAtMs = Date.now();
  const maxDurationMs = Number.isFinite(args.maxMinutes)
    ? args.maxMinutes * 60_000
    : Infinity;
  let stoppedForTimeBudget = false;
  let generatedDays = 0;
  let addedKanji = 0;
  let consecutiveFailures = 0;
  const completedSummary = [];
  const skippedBatches = [];

  try {
    for (const level of args.levels) {
      if (generatedDays >= args.maxDays || stoppedForTimeBudget || consecutiveFailures >= 6) {
        break;
      }

      const levelLower = level.toLowerCase();
      const dataDir = path.join(PUBLIC_DATA_DIR, levelLower);
      const indexPath = path.join(dataDir, 'index.json');
      const masterPath = path.join(MASTER_DIR, `${levelLower}.json`);

      const indexData = await readJsonFile(indexPath, {
        latestDay: 0,
        days: [],
        studiedWords: [],
      });
      const masterData = await readJsonFile(masterPath, null);
      if (!masterData || !Array.isArray(masterData.words)) {
        console.warn(`[${level}] Master list not found (${masterPath}). Skipping.`);
        continue;
      }

      const studiedSet = new Set(indexData.studiedWords ?? []);
      const pending = masterData.words.filter((w) => !studiedSet.has(w.kanji));
      let cursor = 0;

      while (cursor + 10 <= pending.length && generatedDays < args.maxDays) {
        if (consecutiveFailures >= 6) {
          console.warn(
            '\n[FAILURE GUARD STOP] Reached 6 consecutive skipped batches — stopping cleanly so saved checkpoints are preserved.'
          );
          break;
        }
        if (Date.now() - startedAtMs >= maxDurationMs) {
          console.warn(
            `\n[TIME BUDGET STOP] Reached max-minutes (${args.maxMinutes}m) — stopping cleanly so checkpoints can be committed.`
          );
          stoppedForTimeBudget = true;
          break;
        }
        const batchWords = pending.slice(cursor, cursor + 10);
        cursor += 10;

        const kanjiCount = batchWords.filter((w) => w.isKanji).length;
        if (kanjiCount < 4) {
          console.log(`[${level}] Remaining batch has < 4 Kanji words (${kanjiCount}). Stopping level.`);
          break;
        }

        const nextDay = (indexData.latestDay || 0) + 1;
        const paddedDay = String(nextDay).padStart(3, '0');
        const relativeFile = `data/${levelLower}/day-${paddedDay}.json`;
        const outputPath = path.join(dataDir, `day-${paddedDay}.json`);
        const { recommendedTheme } = selectNextTheme(indexData, nextDay);

        console.log(`\n=== [${level}] Building Day ${nextDay} (${batchWords.map((w) => w.kanji).join(', ')}) ===`);

        // Step A: Fill missing Kanji into shared kanji-dict.json
        const missingKanji = extractMissingKanji(batchWords, kanjiDict);
        if (missingKanji.length > 0) {
          console.log(`  [Step A] Adding ${missingKanji.length} new kanji to kanji-dict.json: ${missingKanji.join('')}`);
          let kanjiValid = false;
          for (let attempt = 1; attempt <= 3; attempt++) {
            const resp = await callGeminiQuotaAware({
              apiKey,
              model,
              prompt: buildKanjiDictPrompt(missingKanji),
              responseSchema: KANJI_DICT_RESPONSE_SCHEMA,
              temperature: 0.2,
            });
            const items = Array.isArray(resp?.items) ? resp.items : [];
            const errs = [];
            const byChar = new Map();
            for (const item of items) {
              const itemErrs = validateKanjiDetail(item, `kanji[${item?.char ?? '?'}]`);
              if (itemErrs.length > 0) errs.push(...itemErrs);
              else byChar.set(item.char, item);
            }
            for (const ch of missingKanji) {
              if (!byChar.has(ch)) errs.push(`Missing kanji in response: ${ch}`);
            }
            if (errs.length === 0) {
              for (const ch of missingKanji) {
                kanjiDict[ch] = byChar.get(ch);
              }
              await saveKanjiDict(kanjiDict);
              addedKanji += missingKanji.length;
              kanjiValid = true;
              break;
            }
            console.warn(`  [Step A] Validation retry ${attempt}/3 (${errs.length} error(s)): ${errs[0]}`);
          }
          if (!kanjiValid) {
            console.warn(
              `  [SKIPPED] [${level}] Failed to validate kanji details for candidate Day ${nextDay} (${batchWords.map((w) => w.kanji).join(', ')}). Continuing...`
            );
            skippedBatches.push(`${level}: ${batchWords.map((w) => w.kanji).join('/')}`);
            consecutiveFailures += 1;
            continue;
          }
        }

        // Step B: Build 10-word + 10-quiz Item-Bank Day
        const quizSlots = assignQuizSlots(batchWords);
        const preparedWords = batchWords.map((w, idx) => ({
          ...w,
          id: `day${paddedDay}-w${String(idx + 1).padStart(2, '0')}`,
          rubyHint: w.isKanji ? alignSurfaceAndReading(w.kanji, w.reading) : w.kanji,
          quizType: quizSlots[idx],
        }));

        let previousErrors = [];
        let previousCandidate = null;
        let validDay = null;

        for (let attempt = 1; attempt <= 6; attempt++) {
          const isFreshReset = attempt === 3 || attempt === 5;
          console.log(
            `  [Step B] Attempt ${attempt}/6 for ${level} Day ${nextDay}${isFreshReset ? ' (fresh reset)' : ''}...`
          );
          let candidate;
          try {
            candidate = await callGeminiQuotaAware({
              apiKey,
              model,
              prompt: buildItemBankPrompt({
                level,
                nextDay,
                targetDate,
                theme: recommendedTheme,
                preparedWords,
                previousErrors: isFreshReset ? [] : previousErrors,
                previousCandidate: isFreshReset ? null : previousCandidate,
              }),
              responseSchema: ITEM_BANK_RESPONSE_SCHEMA,
              temperature: isFreshReset ? 0.65 : 0.4,
            });
          } catch (err) {
            if (err instanceof QuotaExhaustedError) throw err;
            console.warn(`  API/JSON error: ${err instanceof Error ? err.message : String(err)}`);
            previousErrors = [`응답 파싱/호출 오류: ${err instanceof Error ? err.message : String(err)}`];
            previousCandidate = null;
            continue;
          }

          // Lock deterministic master fields & auto-repair drifted ruby (e.g. 過古 -> 過去)
          if (candidate && Array.isArray(candidate.words)) {
            preparedWords.forEach((pw, idx) => {
              const target = candidate.words[idx];
              if (target && typeof target === 'object') {
                target.id = pw.id;
                target.kanji = pw.kanji;
                target.reading = pw.reading;
                if (!pw.isKanji) {
                  target.ruby = pw.kanji;
                  target.shinjitai_note = '';
                } else {
                  const strippedRuby = String(target.ruby ?? '').replace(
                    /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[[^\[\]\n]+\]/g,
                    '$1'
                  );
                  if (strippedRuby !== pw.kanji && pw.rubyHint) {
                    target.ruby = pw.rubyHint;
                  }
                }
                delete target.kanji_details;
              }
            });
          }
          if (candidate && Array.isArray(candidate.quizzes)) {
            candidate.quizzes.forEach((q, idx) => {
              if (q && typeof q === 'object') {
                q.id = idx + 1;
              }
            });
          }

          const normalized = await normalizeDayData(candidate, {
            studiedWordsSet: studiedSet,
            nextDay,
          });
          const repairReport = await repairDayQuizzesInPlace(normalized, {
            level,
            byReading: vocabMaps.byReading,
            byLevel: vocabMaps.byLevel,
            kanjiDict,
          });
          if (repairReport.modified) {
            console.log(
              `  [Auto-Repair] kanji_writing=${repairReport.kanjiWritingFixed}, context_blank=${repairReport.contextBlankFixed}, synonym_u=${repairReport.synonymUnderlineFixed}, tags=${repairReport.strayTagsRemoved}, shinjitai_note=${repairReport.shinjitaiNoteFilled}`
            );
          }
          // Keep Item-Bank files compact: kanji_details live in shared kanji-dict.json
          if (Array.isArray(normalized?.words)) {
            for (const w of normalized.words) {
              if (w && typeof w === 'object') {
                delete w.kanji_details;
              }
            }
          }

          const errs = validateDayData(normalized, {
            expectedDay: nextDay,
            expectedDate: targetDate,
            studiedWords: Array.from(studiedSet),
            expectedQuizCount: 10,
            requireKanjiDetails: true,
            kanjiDict,
          });

          if (errs.length === 0) {
            validDay = normalized;
            break;
          }
          console.warn(`  Validation failed (${errs.length} error(s)). Retrying...`);
          errs.slice(0, 5).forEach((e) => console.warn(`    - ${e}`));
          previousErrors = errs;
          previousCandidate = normalized;
        }

        if (!validDay) {
          console.warn(
            `  [SKIPPED] [${level}] Failed to validate candidate Day ${nextDay} after 6 attempts (${batchWords.map((w) => w.kanji).join(', ')}). Leaving words un-added for future retry.`
          );
          skippedBatches.push(`${level}: ${batchWords.map((w) => w.kanji).join('/')}`);
          consecutiveFailures += 1;
          continue;
        }

        await fs.mkdir(dataDir, { recursive: true });
        await fs.writeFile(outputPath, `${JSON.stringify(validDay, null, 2)}\n`, 'utf8');

        for (const w of validDay.words) {
          studiedSet.add(w.kanji);
        }
        indexData.latestDay = nextDay;
        indexData.days = [
          ...(indexData.days ?? []),
          {
            day: nextDay,
            date: targetDate,
            file: relativeFile,
            theme: validDay.theme,
            wordCount: validDay.words.length,
            quizCount: validDay.quizzes.length,
          },
        ];
        indexData.studiedWords = Array.from(studiedSet);
        await fs.writeFile(indexPath, `${JSON.stringify(indexData, null, 2)}\n`, 'utf8');

        generatedDays += 1;
        consecutiveFailures = 0;
        completedSummary.push(`${level} Day ${nextDay}`);
        console.log(`  Checkpoint saved: public/${relativeFile}`);
      }
    }
  } catch (err) {
    if (err instanceof QuotaExhaustedError) {
      console.warn(`\n[CHECKPOINT STOP] Gemini daily quota exhausted: ${err.message}`);
      console.log(`Completed Days (${generatedDays}): ${completedSummary.join(', ') || 'none'}`);
      console.log(`New Kanji added to kanji-dict.json: ${addedKanji}`);
      console.log('Re-run later (or via GitHub Actions) to resume cleanly from the next unbuilt Day.');
      return;
    }
    throw err;
  }

  console.log(`\nBuild complete! Generated ${generatedDays} Day(s), added ${addedKanji} Kanji.`);
  if (completedSummary.length > 0) {
    console.log(`Checkpoints: ${completedSummary.join(', ')}`);
  }
  if (skippedBatches.length > 0) {
    console.warn(`Skipped batches (${skippedBatches.length}): ${skippedBatches.join(' | ')}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
