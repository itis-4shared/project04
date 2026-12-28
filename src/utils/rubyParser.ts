export type RubyToken =
  | { kind: 'text'; value: string }
  | { kind: 'ruby'; base: string; reading: string }
  | { kind: 'underline'; children: Exclude<RubyToken, { kind: 'underline' }>[] };

const RUBY_PATTERN = /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[([^\[\]\n]+)\]/g;
const UNDERLINE_PATTERN = /<u>([\s\S]*?)<\/u>/g;

function parseRubySegment(segment: string): Exclude<RubyToken, { kind: 'underline' }>[] {
  const tokens: Exclude<RubyToken, { kind: 'underline' }>[] = [];
  let lastIndex = 0;
  RUBY_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null = RUBY_PATTERN.exec(segment);
  while (match !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: segment.slice(lastIndex, match.index) });
    }
    tokens.push({
      kind: 'ruby',
      base: match[1],
      reading: match[2],
    });
    lastIndex = match.index + match[0].length;
    match = RUBY_PATTERN.exec(segment);
  }

  if (lastIndex < segment.length) {
    tokens.push({ kind: 'text', value: segment.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Safely parses `漢[かん]字[じ]` ruby annotations and `<u>...</u>` underline spans
 * into structured tokens without using dangerouslySetInnerHTML.
 */
export function parseRubyMarkup(input: string): RubyToken[] {
  const tokens: RubyToken[] = [];
  let lastIndex = 0;
  UNDERLINE_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null = UNDERLINE_PATTERN.exec(input);
  while (match !== null) {
    if (match.index > lastIndex) {
      tokens.push(...parseRubySegment(input.slice(lastIndex, match.index)));
    }
    tokens.push({
      kind: 'underline',
      children: parseRubySegment(match[1]),
    });
    lastIndex = match.index + match[0].length;
    match = UNDERLINE_PATTERN.exec(input);
  }

  if (lastIndex < input.length) {
    tokens.push(...parseRubySegment(input.slice(lastIndex)));
  }

  return tokens;
}

/**
 * Removes ruby brackets and underline tags for plain-text Markdown exports.
 */
export function stripRubyMarkup(input: string): string {
  return input
    .replace(/<\/?u>/g, '')
    .replace(/([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[([^\[\]\n]+)\]/g, '$1($2)');
}
