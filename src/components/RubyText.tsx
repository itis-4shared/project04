import { Fragment } from 'react';
import { parseRubyMarkup, type RubyToken } from '../utils/rubyParser';

interface RubyTextProps {
  text: string;
  showFurigana?: boolean;
  className?: string;
  as?: 'span' | 'p' | 'div';
}

function renderInlineTokens(
  tokens: Exclude<RubyToken, { kind: 'underline' }>[],
  showFurigana: boolean,
  keyPrefix: string
) {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (token.kind === 'text') {
      return <Fragment key={key}>{token.value}</Fragment>;
    }
    return (
      <ruby key={key}>
        {token.base}
        {showFurigana && <rt>{token.reading}</rt>}
      </ruby>
    );
  });
}

export function RubyText({
  text,
  showFurigana = true,
  className = '',
  as: Component = 'span',
}: RubyTextProps) {
  const tokens = parseRubyMarkup(text);
  const combinedClass = `ruby-line wrap-safe ${className}`.trim();

  return (
    <Component className={combinedClass}>
      {tokens.map((token, idx) => {
        if (token.kind === 'underline') {
          return (
            <u key={`u-${idx}`} className="quiz-underline">
              {renderInlineTokens(token.children, showFurigana, `u-${idx}`)}
            </u>
          );
        }
        if (token.kind === 'text') {
          return <Fragment key={`t-${idx}`}>{token.value}</Fragment>;
        }
        return (
          <ruby key={`r-${idx}`}>
            {token.base}
            {showFurigana && <rt>{token.reading}</rt>}
          </ruby>
        );
      })}
    </Component>
  );
}
