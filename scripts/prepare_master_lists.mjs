import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const OUT_DIR = path.join(ROOT_DIR, 'scripts', 'master-vocab');
const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];

const HAS_KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const VALID_KANJI_SURFACE_RE =
  /^[\u4E00-\u9FFF\u3400-\u4DBF々ヶ\u3041-\u3096\u30A1-\u30FAー]+$/;
const PURE_HIRAGANA_RE = /^[\u3041-\u3096ー]+$/;
const PURE_KANA_RE = /^[\u3041-\u3096\u30A1-\u30FAー]+$/;

function katakanaToHiragana(str) {
  return String(str ?? '').replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

function parseArgs(argv) {
  const args = { ref: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ref' && argv[i + 1]) {
      args.ref = argv[i + 1].trim();
      i += 1;
    }
  }
  return args;
}

async function resolveUpstreamRef(explicitRef) {
  if (explicitRef) return explicitRef;
  try {
    const res = await fetch('https://api.github.com/repos/evanclan/OpenJLPT/commits/main', {
      headers: { 'User-Agent': 'project04-jlpt-pwa' },
    });
    if (res.ok) {
      const json = await res.json();
      if (json && typeof json.sha === 'string' && json.sha.length >= 7) {
        return json.sha;
      }
    }
  } catch {
    // fallback to main
  }
  return 'main';
}

async function readIndexInfo(level) {
  const levelLower = level.toLowerCase();
  const indexPath = path.join(ROOT_DIR, 'public', 'data', levelLower, 'index.json');
  try {
    const raw = await fs.readFile(indexPath, 'utf8');
    const data = JSON.parse(raw);
    return {
      existingDaysCount: Array.isArray(data.days) ? data.days.length : 0,
      studiedWords: Array.isArray(data.studiedWords) ? data.studiedWords : [],
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { existingDaysCount: 0, studiedWords: [] };
    }
    throw err;
  }
}

function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const surface = String(entry.word ?? '').trim();
  const rawReading = String(entry.reading ?? surface).trim();
  if (!surface || surface.length > 20) return null;

  const glossEn =
    Array.isArray(entry.meanings) && entry.meanings.length > 0
      ? entry.meanings.slice(0, 3).map((m) => String(m).trim()).filter(Boolean).join('; ')
      : '';
  const pos =
    Array.isArray(entry.pos) && entry.pos.length > 0
      ? entry.pos.slice(0, 2).map((p) => String(p).trim()).filter(Boolean).join(',')
      : '';

  if (HAS_KANJI_RE.test(surface)) {
    if (!VALID_KANJI_SURFACE_RE.test(surface)) return null;
    const hiraReading = katakanaToHiragana(rawReading);
    if (!PURE_HIRAGANA_RE.test(hiraReading)) return null;
    return {
      kanji: surface,
      reading: hiraReading,
      isKanji: true,
      glossEn,
      pos,
    };
  }

  if (!PURE_KANA_RE.test(surface)) return null;
  return {
    kanji: surface,
    reading: surface,
    isKanji: false,
    glossEn,
    pos,
  };
}

function buildBalancedBatches(entries, level) {
  const kanjiQueue = entries.filter((e) => e.isKanji);
  const kanaQueue = entries.filter((e) => !e.isKanji);
  const preferredKana = level === 'N1' ? 2 : 3;

  const batches = [];
  let kIdx = 0;
  let cIdx = 0;

  while (kanjiQueue.length - kIdx >= 4 && kanjiQueue.length - kIdx + (kanaQueue.length - cIdx) >= 10) {
    const availKanji = kanjiQueue.length - kIdx;
    const availKana = kanaQueue.length - cIdx;

    let kanaTake = Math.min(availKana, preferredKana);
    let kanjiTake = 10 - kanaTake;

    if (kanjiTake > availKanji) {
      kanjiTake = availKanji;
      kanaTake = 10 - kanjiTake;
    }

    if (kanjiTake < 4 || kanaTake > availKana) {
      break;
    }

    const batch = [
      ...kanjiQueue.slice(kIdx, kIdx + kanjiTake),
      ...kanaQueue.slice(cIdx, cIdx + kanaTake),
    ];
    batches.push(batch);
    kIdx += kanjiTake;
    cIdx += kanaTake;
  }

  const droppedTailCount = kanjiQueue.length - kIdx + (kanaQueue.length - cIdx);
  return {
    batches,
    words: batches.flat(),
    droppedTailCount,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const upstreamRef = await resolveUpstreamRef(args.ref);
  console.log(`Fetching OpenJLPT vocab JSONs from ref: ${upstreamRef}`);

  await fs.mkdir(OUT_DIR, { recursive: true });

  const globalSeen = new Set();
  const generatedAt = new Date().toISOString();
  const summary = [];

  for (const level of LEVELS) {
    const levelLower = level.toLowerCase();
    const { existingDaysCount, studiedWords } = await readIndexInfo(level);
    const levelStudiedSet = new Set(studiedWords);

    const url = `https://raw.githubusercontent.com/evanclan/OpenJLPT/${upstreamRef}/data/json/vocab/${levelLower}.json`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url} (HTTP ${res.status})`);
    }
    const rawList = await res.json();
    if (!Array.isArray(rawList)) {
      throw new Error(`Unexpected JSON structure from ${url}`);
    }

    const levelSeen = new Set();
    const accepted = [];
    let skippedInvalid = 0;
    let skippedDup = 0;

    for (const raw of rawList) {
      const item = normalizeEntry(raw);
      if (!item) {
        skippedInvalid += 1;
        continue;
      }
      if (levelStudiedSet.has(item.kanji) || globalSeen.has(item.kanji) || levelSeen.has(item.kanji)) {
        skippedDup += 1;
        continue;
      }
      levelSeen.add(item.kanji);
      accepted.push(item);
    }

    for (const w of studiedWords) {
      globalSeen.add(w);
    }
    for (const item of accepted) {
      globalSeen.add(item.kanji);
    }

    const { batches, words, droppedTailCount } = buildBalancedBatches(accepted, level);
    const kanjiCount = words.filter((w) => w.isKanji).length;
    const kanaCount = words.length - kanjiCount;

    const payload = {
      level,
      source: 'OpenJLPT v0.3.0 (evanclan/OpenJLPT, CC-BY-SA-4.0 / JMdict)',
      upstreamRef,
      generatedAt,
      existingDaysCount,
      existingStudiedCount: studiedWords.length,
      remainingWordCount: words.length,
      plannedNewDays: batches.length,
      droppedTailCount,
      words,
    };

    const outPath = path.join(OUT_DIR, `${levelLower}.json`);
    await fs.writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

    summary.push({
      level,
      raw: rawList.length,
      existing: studiedWords.length,
      skippedInvalid,
      skippedDup,
      remaining: words.length,
      kanji: kanjiCount,
      kana: kanaCount,
      plannedDays: batches.length,
      droppedTail: droppedTailCount,
    });
  }

  console.table(summary);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
