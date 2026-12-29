import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

const KANJI_TEST_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/;
const RUBY_TOKEN_RE = /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[([^\[\]\n]+)\]/g;
const PURE_HIRAGANA_CHAR_RE = /^[\u3041-\u3096]$/;

let tokenizerPromise = null;

export function getTokenizer() {
  if (!tokenizerPromise) {
    tokenizerPromise = new Promise((resolve, reject) => {
      try {
        const kuromoji = require('kuromoji');
        const pkgPath = require.resolve('kuromoji/package.json');
        const dicPath = path.join(path.dirname(pkgPath), 'dict');
        kuromoji.builder({ dicPath }).build((err, tokenizer) => {
          if (err) reject(err);
          else resolve(tokenizer);
        });
      } catch (err) {
        reject(err);
      }
    });
  }
  return tokenizerPromise;
}

export function katakanaToHiragana(str) {
  return String(str ?? '').replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Aligns a surface string containing kanji + optional hiragana okurigana
 * with its pure-hiragana reading into `漢[かん]字[じ]` / `取[と]り組[く]み` format.
 */
export function alignSurfaceAndReading(surface, hiraReading) {
  if (!surface || !KANJI_TEST_RE.test(surface)) return surface;
  if (!hiraReading || !/^[\u3041-\u3096ー]+$/.test(hiraReading)) return surface;

  let sStart = 0;
  let rStart = 0;
  while (
    sStart < surface.length &&
    rStart < hiraReading.length &&
    PURE_HIRAGANA_CHAR_RE.test(surface[sStart]) &&
    surface[sStart] === hiraReading[rStart]
  ) {
    sStart += 1;
    rStart += 1;
  }

  let sEnd = surface.length;
  let rEnd = hiraReading.length;
  while (
    sEnd > sStart &&
    rEnd > rStart &&
    PURE_HIRAGANA_CHAR_RE.test(surface[sEnd - 1]) &&
    surface[sEnd - 1] === hiraReading[rEnd - 1]
  ) {
    sEnd -= 1;
    rEnd -= 1;
  }

  const prefix = surface.slice(0, sStart);
  const suffix = surface.slice(sEnd);
  const midSurface = surface.slice(sStart, sEnd);
  const midReading = hiraReading.slice(rStart, rEnd);

  if (!midSurface || !KANJI_TEST_RE.test(midSurface) || !midReading) {
    return surface;
  }

  // Split midSurface into alternating kanji-run and hiragana-run chunks
  const chunks = [];
  for (const ch of midSurface) {
    const isKanji = KANJI_TEST_RE.test(ch);
    const last = chunks[chunks.length - 1];
    if (last && last.isKanji === isKanji) {
      last.text += ch;
    } else {
      chunks.push({ isKanji, text: ch });
    }
  }

  if (chunks.length === 1 && chunks[0].isKanji) {
    return `${prefix}${midSurface}[${midReading}]${suffix}`;
  }

  // Try matching internal okurigana anchors (e.g., "取り組" + "とりく" -> 取[と]り組[く])
  const patternParts = chunks.map((c) =>
    c.isKanji ? '([\\u3041-\\u3096ー]+)' : escapeRegExp(c.text)
  );
  const anchorRe = new RegExp(`^${patternParts.join('')}$`);
  const match = anchorRe.exec(midReading);
  if (match) {
    let groupIdx = 1;
    const built = chunks
      .map((c) => {
        if (!c.isKanji) return c.text;
        const r = match[groupIdx++];
        return `${c.text}[${r}]`;
      })
      .join('');
    return `${prefix}${built}${suffix}`;
  }

  // Fallback if internal kana doesn't align cleanly: only annotate pure-kanji sub-runs if single
  return surface;
}

async function annotatePlainSegment(segment) {
  if (!segment || !KANJI_TEST_RE.test(segment)) return segment;
  const tokenizer = await getTokenizer();
  const tokens = tokenizer.tokenize(segment);

  return tokens
    .map((tok) => {
      const surf = tok.surface_form ?? '';
      if (!KANJI_TEST_RE.test(surf)) return surf;
      const rawReading =
        tok.reading && tok.reading !== '*'
          ? tok.reading
          : tok.pronunciation && tok.pronunciation !== '*'
            ? tok.pronunciation
            : '';
      if (!rawReading) return surf;
      const hira = katakanaToHiragana(rawReading);
      return alignSurfaceAndReading(surf, hira);
    })
    .join('');
}

async function annotateChunkPreservingExistingRuby(chunk) {
  if (!chunk || !KANJI_TEST_RE.test(chunk)) return chunk;

  const pieces = [];
  let lastIndex = 0;
  RUBY_TOKEN_RE.lastIndex = 0;
  let match = RUBY_TOKEN_RE.exec(chunk);
  while (match !== null) {
    if (match.index > lastIndex) {
      pieces.push({ annotated: false, value: chunk.slice(lastIndex, match.index) });
    }
    pieces.push({ annotated: true, value: match[0] });
    lastIndex = match.index + match[0].length;
    match = RUBY_TOKEN_RE.exec(chunk);
  }
  if (lastIndex < chunk.length) {
    pieces.push({ annotated: false, value: chunk.slice(lastIndex) });
  }

  const out = [];
  for (const p of pieces) {
    if (p.annotated) {
      out.push(p.value);
    } else {
      out.push(await annotatePlainSegment(p.value));
    }
  }
  return out.join('');
}

/**
 * Automatically fills in `[hiragana]` furigana on any remaining bare kanji
 * while preserving already-annotated `漢[かん]字[じ]` spans.
 *
 * - `protectUnderline: true` leaves `<u>...</u>` completely untouched (for `kanji_reading` / `kanji_writing`).
 * - `protectUnderline: false` preserves `<u>` and `</u>` tags while annotating inside `<u>...</u>` too.
 */
export async function autoAnnotateJapanese(text, { protectUnderline = false } = {}) {
  if (typeof text !== 'string' || !text) return text;

  if (protectUnderline) {
    const parts = text.split(/(<u>[\s\S]*?<\/u>)/g);
    const out = [];
    for (const part of parts) {
      if (part.startsWith('<u>')) {
        out.push(part);
      } else {
        out.push(await annotateChunkPreservingExistingRuby(part));
      }
    }
    return out.join('');
  }

  const parts = text.split(/(<\/?u>)/g);
  const out = [];
  for (const part of parts) {
    if (part === '<u>' || part === '</u>') {
      out.push(part);
    } else {
      out.push(await annotateChunkPreservingExistingRuby(part));
    }
  }
  return out.join('');
}

/**
 * Converts Japanese text (possibly mixing Kanji/Katakana/Hiragana) into pure Hiragana
 * using kuromoji readings. Leaves already-hiragana tokens untouched.
 */
export async function toPureHiragana(text) {
  if (typeof text !== 'string' || !text) return text;
  const tokenizer = await getTokenizer();
  const tokens = tokenizer.tokenize(text);
  return tokens
    .map((tok) => {
      const surf = tok.surface_form ?? '';
      const rawReading =
        tok.reading && tok.reading !== '*'
          ? tok.reading
          : tok.pronunciation && tok.pronunciation !== '*'
            ? tok.pronunciation
            : surf;
      return katakanaToHiragana(rawReading);
    })
    .join('');
}
