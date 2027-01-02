import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { autoAnnotateJapanese } from './auto_furigana.mjs';
import { validateDayData } from './generate_daily.mjs';

const ROOT_DIR = process.cwd();
const PUBLIC_DATA_DIR = path.join(ROOT_DIR, 'public', 'data');
const MASTER_DIR = path.join(ROOT_DIR, 'scripts', 'master-vocab');
const KANJI_DICT_PATH = path.join(PUBLIC_DATA_DIR, 'kanji-dict.json');
const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];

const HAS_KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const KANJI_DETAIL_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/g;
const PURE_HIRAGANA_RE = /^[\u3041-\u3096ー]+$/;
const KANJI_WORD_IN_DETAIL_RE =
  /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ][\u4E00-\u9FFF\u3400-\u4DBF々ヶ\u3041-\u3096]*)/;
const STRAY_TAG_RE = /<\/?(?!u\b)[a-z][a-z0-9]*\b[^>]*>/gi;
const EMPTY_BLANK_RE = /[（(][\s　]*[)）]/;
const RUBY_TOKEN_RE = /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[[^\[\]\n]+\]/g;

function stripRubyAndTags(s) {
  return String(s ?? '')
    .replace(/<\/?u>/g, '')
    .replace(RUBY_TOKEN_RE, '$1');
}

function stripStrayTags(s) {
  return typeof s === 'string' ? s.replace(STRAY_TAG_RE, '') : s;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function readJson(p, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(p, 'utf8'));
  } catch (err) {
    if (fallback !== null && err && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function buildVocabMaps() {
  const byReading = new Map(); // reading -> [{ kanji, level, reading }]
  const byLevel = {}; // level -> [{ kanji, reading }]

  const addEntry = (level, kanji, reading) => {
    if (!kanji || !HAS_KANJI_RE.test(kanji) || !reading) return;
    if (!byLevel[level]) byLevel[level] = [];
    byLevel[level].push({ kanji, reading });
    if (!byReading.has(reading)) byReading.set(reading, []);
    const list = byReading.get(reading);
    if (!list.some((x) => x.kanji === kanji)) {
      list.push({ kanji, level, reading });
    }
  };

  for (const level of LEVELS) {
    const levelLower = level.toLowerCase();
    const master = await readJson(path.join(MASTER_DIR, `${levelLower}.json`), { words: [] });
    for (const w of master.words ?? []) {
      if (w.isKanji) addEntry(level, w.kanji, w.reading);
    }

    const dir = path.join(PUBLIC_DATA_DIR, levelLower);
    try {
      const files = await fs.readdir(dir);
      for (const f of files) {
        if (!/^day-\d+\.json$/.test(f)) continue;
        const d = await readJson(path.join(dir, f));
        for (const w of d?.words ?? []) {
          addEntry(level, w.kanji, w.reading);
        }
      }
    } catch {
      // skip missing dir
    }
  }

  return { byReading, byLevel };
}

function pickFallbackDistractor(level, targetWord, usedSet, byLevel) {
  const pool = byLevel[level] ?? [];
  const targetLen = targetWord.length;

  let hash = 0;
  for (let i = 0; i < targetWord.length; i++) {
    hash = (hash * 31 + targetWord.charCodeAt(i)) >>> 0;
  }

  const sameLen = pool.filter(
    (w) =>
      w.kanji.length === targetLen &&
      !usedSet.has(w.kanji) &&
      !w.kanji.includes('[') &&
      HAS_KANJI_RE.test(w.kanji)
  );
  const candidates =
    sameLen.length > 0
      ? sameLen
      : pool.filter((w) => !usedSet.has(w.kanji) && HAS_KANJI_RE.test(w.kanji));
  if (candidates.length === 0) return null;
  return candidates[(hash + usedSet.size * 7) % candidates.length];
}

function extractKanjiFromDetail(detail, targetWord, usedSet) {
  if (!detail || typeof detail !== 'string') return null;
  const matches = detail.match(new RegExp(KANJI_WORD_IN_DETAIL_RE.source, 'g')) ?? [];
  for (const cand of matches) {
    const clean = cand.replace(/[はがをにでとのやもへ]+$/, '');
    if (clean && HAS_KANJI_RE.test(clean) && clean !== targetWord && !usedSet.has(clean)) {
      return clean;
    }
  }
  return null;
}

function repairContextBlank(prompt, refWord) {
  let p = prompt;
  p = p.replace(/[（(][\s　]*<u>[\s\S]*?<\/u>[\s　]*[)）]/g, '（　　）');
  if (EMPTY_BLANK_RE.test(p)) return p;

  p = p.replace(/\[[\s　]*<u>[\s\S]*?<\/u>(?:\[[^\[\]]*\])?[\s　]*\]/g, '（　　）');
  if (EMPTY_BLANK_RE.test(p)) return p;

  if (refWord) {
    const reParen = new RegExp(`[（(][^（）()]*${escapeRegExp(refWord.kanji)}[^（）()]*[)）]`);
    if (reParen.test(p)) {
      p = p.replace(reParen, '（　　）');
      if (EMPTY_BLANK_RE.test(p)) return p;
    }
    const reParenRuby = new RegExp(`[（(][^（）()]*${escapeRegExp(refWord.ruby)}[^（）()]*[)）]`);
    if (reParenRuby.test(p)) {
      p = p.replace(reParenRuby, '（　　）');
      if (EMPTY_BLANK_RE.test(p)) return p;
    }
  }

  p = p.replace(/(^|[^一-龥々ヶ〆〇])\[([^\[\]]+)\]/g, (m, pre, inner) => {
    const plain = stripRubyAndTags(inner);
    if (
      refWord &&
      (plain.includes(refWord.kanji) || plain === refWord.reading || inner.includes('['))
    ) {
      return `${pre}（　　）`;
    }
    return m;
  });
  if (EMPTY_BLANK_RE.test(p)) return p;

  if (refWord && /<u>[\s\S]*?<\/u>/.test(p)) {
    p = p.replace(/([\u4E00-\u9FFF\u3400-\u4DBF々ヶ\u3041-\u3096]*)<u>[\s\S]*?<\/u>/, '（　　）');
    if (EMPTY_BLANK_RE.test(p)) return p;
  }

  if (refWord) {
    if (p.includes(refWord.ruby)) {
      p = p.replace(refWord.ruby, '（　　）');
    } else if (p.includes(refWord.kanji)) {
      p = p.replace(refWord.kanji, '（　　）');
    }
  }
  return p;
}

function repairSynonymUnderline(prompt, refWord) {
  const p = prompt;
  if (/<u>[\s\S]*?<\/u>/.test(p)) return p;

  const bracketed = p.match(/(^|[^一-龥々ヶ〆〇])\[([^\[\]]+)\]/);
  if (bracketed) {
    return p.replace(bracketed[0], `${bracketed[1]}<u>${bracketed[2]}</u>`);
  }

  if (refWord) {
    if (p.includes(refWord.ruby)) return p.replace(refWord.ruby, `<u>${refWord.ruby}</u>`);
    if (p.includes(refWord.kanji)) return p.replace(refWord.kanji, `<u>${refWord.kanji}</u>`);
    if (p.includes(refWord.reading)) return p.replace(refWord.reading, `<u>${refWord.reading}</u>`);
  }

  const spaceIdx = p.indexOf(' ');
  if (spaceIdx > 0) {
    return `<u>${p.slice(0, spaceIdx)}</u>${p.slice(spaceIdx)}`;
  }
  return `<u>${p.replace(/[。.]$/, '')}</u>${p.endsWith('。') ? '。' : ''}`;
}

function synthesizeShinjitaiNote(wordKanji, kanjiDict) {
  if (!kanjiDict || typeof kanjiDict !== 'object') return '';
  const chars = Array.from(new Set(String(wordKanji ?? '').match(KANJI_DETAIL_CHAR_RE) ?? []));
  if (chars.length === 0) return '';
  const parts = [];
  for (const ch of chars) {
    const info = kanjiDict[ch];
    if (info?.hun_eum && info?.formation) {
      parts.push(`${ch}(${info.hun_eum}·${info.formation})`);
    }
  }
  if (parts.length === 0) return '';
  return `${parts.join(', ')} 한자로 구성된 어휘입니다.`;
}

/**
 * Deterministically repairs common LLM formatting defects in-place:
 * - stray HTML tags (keeps only <u> / </u>)
 * - empty shinjitai_note for Kanji words (synthesized from shared kanjiDict)
 * - kanji_writing choices lacking Kanji, containing ruby, duplicated, or mismatched answer
 * - context_usage missing an empty blank （　　）
 * - synonym missing <u>...</u> underline
 */
export async function repairDayQuizzesInPlace(
  dayData,
  { level, byReading, byLevel, kanjiDict = null }
) {
  const report = {
    modified: false,
    strayTagsRemoved: 0,
    shinjitaiNoteFilled: 0,
    kanjiWritingFixed: 0,
    kanjiWritingChoicesReplaced: 0,
    kanjiWritingFromDetail: 0,
    kanjiWritingFromDict: 0,
    kanjiWritingFromPool: 0,
    contextBlankFixed: 0,
    synonymUnderlineFixed: 0,
  };

  if (!dayData || typeof dayData !== 'object') return report;

  const wordById = new Map((dayData.words ?? []).map((w) => [w.id, w]));

  for (const w of dayData.words ?? []) {
    if (!w || typeof w !== 'object') continue;
    if (w?.example?.jp_ruby && STRAY_TAG_RE.test(w.example.jp_ruby)) {
      w.example.jp_ruby = stripStrayTags(w.example.jp_ruby);
      report.strayTagsRemoved += 1;
      report.modified = true;
    }
    if (
      typeof w.kanji === 'string' &&
      HAS_KANJI_RE.test(w.kanji) &&
      (!w.shinjitai_note || !String(w.shinjitai_note).trim()) &&
      kanjiDict
    ) {
      const synth = synthesizeShinjitaiNote(w.kanji, kanjiDict);
      if (synth) {
        w.shinjitai_note = synth;
        report.shinjitaiNoteFilled += 1;
        report.modified = true;
      }
    }
  }

  for (const q of dayData.quizzes ?? []) {
    if (!q || typeof q !== 'object') continue;
    const refWord = wordById.get(q.word_id);

    if (typeof q.prompt_ruby === 'string' && STRAY_TAG_RE.test(q.prompt_ruby)) {
      q.prompt_ruby = stripStrayTags(q.prompt_ruby);
      report.strayTagsRemoved += 1;
      report.modified = true;
    }
    if (Array.isArray(q.choices)) {
      q.choices = q.choices.map((c) => {
        if (typeof c === 'string' && STRAY_TAG_RE.test(c)) {
          report.strayTagsRemoved += 1;
          report.modified = true;
          return stripStrayTags(c);
        }
        return c;
      });
    }

    // 1. Repair kanji_writing choices (must ALL contain Kanji, no ruby, answer === targetWord)
    if (
      q.type === 'kanji_writing' &&
      refWord &&
      Array.isArray(q.choices) &&
      q.choices.length === 4 &&
      Number.isInteger(q.answer_index) &&
      q.answer_index >= 0 &&
      q.answer_index <= 3
    ) {
      const needsFix =
        q.choices[q.answer_index] !== refWord.kanji ||
        q.choices.some(
          (c) =>
            typeof c !== 'string' ||
            !HAS_KANJI_RE.test(c) ||
            c.includes('[') ||
            c.includes(']')
        ) ||
        new Set(q.choices).size !== 4;

      if (needsFix) {
        report.kanjiWritingFixed += 1;
        report.modified = true;
        const nextChoices = [...q.choices];
        const nextDetails = Array.isArray(q.choice_details_ko)
          ? [...q.choice_details_ko]
          : ['', '', '', ''];

        nextChoices[q.answer_index] = refWord.kanji;
        const used = new Set([refWord.kanji]);

        for (let i = 0; i < 4; i++) {
          if (i === q.answer_index) continue;
          const clean = stripRubyAndTags(nextChoices[i]).trim();
          if (HAS_KANJI_RE.test(clean) && !used.has(clean)) {
            nextChoices[i] = clean;
            used.add(clean);
          } else {
            nextChoices[i] = '';
          }
        }

        for (let i = 0; i < 4; i++) {
          if (i === q.answer_index || nextChoices[i]) continue;
          report.kanjiWritingChoicesReplaced += 1;
          const origReading = String(q.choices[i] ?? '').trim();

          const fromDetail = extractKanjiFromDetail(nextDetails[i], refWord.kanji, used);
          if (fromDetail) {
            nextChoices[i] = fromDetail;
            used.add(fromDetail);
            report.kanjiWritingFromDetail += 1;
            continue;
          }

          const dictMatches = PURE_HIRAGANA_RE.test(origReading)
            ? (byReading.get(origReading) ?? []).filter((m) => !used.has(m.kanji))
            : [];
          if (dictMatches.length > 0) {
            const sameLevel = dictMatches.find((m) => m.level === level) ?? dictMatches[0];
            nextChoices[i] = sameLevel.kanji;
            used.add(sameLevel.kanji);
            if (!nextDetails[i] || nextDetails[i].trim() === '오답입니다.') {
              nextDetails[i] = `오답입니다. ${sameLevel.kanji}(${sameLevel.reading})는 다른 단어입니다.`;
            }
            report.kanjiWritingFromDict += 1;
            continue;
          }

          const fallback = pickFallbackDistractor(level, refWord.kanji, used, byLevel);
          if (fallback) {
            nextChoices[i] = fallback.kanji;
            used.add(fallback.kanji);
            nextDetails[i] = `오답입니다. ${fallback.kanji}(${fallback.reading})는 다른 단어입니다.`;
            report.kanjiWritingFromPool += 1;
          }
        }

        q.choices = nextChoices;
        q.choice_details_ko = nextDetails;
      }
    }

    // 2. Repair context_usage missing blank
    if (
      q.type === 'context_usage' &&
      typeof q.prompt_ruby === 'string' &&
      !EMPTY_BLANK_RE.test(q.prompt_ruby)
    ) {
      const repaired = repairContextBlank(q.prompt_ruby, refWord);
      if (repaired !== q.prompt_ruby) {
        q.prompt_ruby = await autoAnnotateJapanese(repaired, { protectUnderline: false });
        report.contextBlankFixed += 1;
        report.modified = true;
      }
    }

    // 3. Repair synonym missing <u>...</u>
    if (
      q.type === 'synonym' &&
      typeof q.prompt_ruby === 'string' &&
      !/<u>[\s\S]*?<\/u>/.test(q.prompt_ruby)
    ) {
      const repaired = repairSynonymUnderline(q.prompt_ruby, refWord);
      if (repaired !== q.prompt_ruby) {
        q.prompt_ruby = await autoAnnotateJapanese(repaired, { protectUnderline: false });
        report.synonymUnderlineFixed += 1;
        report.modified = true;
      }
    }
  }

  return report;
}

async function main() {
  const { byReading, byLevel } = await buildVocabMaps();
  const kanjiDict = await readJson(KANJI_DICT_PATH, {});

  const stats = {
    filesScanned: 0,
    filesModified: 0,
    strayTagsRemoved: 0,
    shinjitaiNoteFilled: 0,
    kanjiWritingFixed: 0,
    kanjiWritingChoicesReplaced: 0,
    kanjiWritingFromDetail: 0,
    kanjiWritingFromDict: 0,
    kanjiWritingFromPool: 0,
    contextBlankFixed: 0,
    synonymUnderlineFixed: 0,
    remainingErrors: 0,
  };

  for (const level of LEVELS) {
    const levelLower = level.toLowerCase();
    const dir = path.join(PUBLIC_DATA_DIR, levelLower);
    const indexData = await readJson(path.join(dir, 'index.json'), { days: [], studiedWords: [] });

    let files;
    try {
      files = (await fs.readdir(dir)).filter((f) => /^day-\d+\.json$/.test(f)).sort();
    } catch {
      continue;
    }

    for (const file of files) {
      stats.filesScanned += 1;
      const fullPath = path.join(dir, file);
      const dayData = await readJson(fullPath);
      if (!dayData) continue;

      const report = await repairDayQuizzesInPlace(dayData, {
        level,
        byReading,
        byLevel,
        kanjiDict,
      });

      if (report.modified) {
        stats.filesModified += 1;
        stats.strayTagsRemoved += report.strayTagsRemoved;
        stats.shinjitaiNoteFilled += report.shinjitaiNoteFilled;
        stats.kanjiWritingFixed += report.kanjiWritingFixed;
        stats.kanjiWritingChoicesReplaced += report.kanjiWritingChoicesReplaced;
        stats.kanjiWritingFromDetail += report.kanjiWritingFromDetail;
        stats.kanjiWritingFromDict += report.kanjiWritingFromDict;
        stats.kanjiWritingFromPool += report.kanjiWritingFromPool;
        stats.contextBlankFixed += report.contextBlankFixed;
        stats.synonymUnderlineFixed += report.synonymUnderlineFixed;
        await fs.writeFile(fullPath, `${JSON.stringify(dayData, null, 2)}\n`, 'utf8');
      }

      const allowSelfWords = new Set((dayData.words ?? []).map((w) => w.kanji));
      const errs = validateDayData(dayData, {
        studiedWords: indexData.studiedWords ?? [],
        allowSelfWords,
        requireKanjiDetails: true,
        kanjiDict,
      });
      if (errs.length > 0) {
        stats.remainingErrors += errs.length;
        console.error(`[REMAINING ERRORS] ${level} ${file} (${errs.length}):`);
        errs.forEach((e) => console.error(`  - ${e}`));
      }
    }
  }

  console.log('\n=== Repair Summary ===');
  console.log(stats);
  if (stats.remainingErrors > 0) {
    process.exit(1);
  }
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
