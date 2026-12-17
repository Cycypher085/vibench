/** The longest first sentence, in characters (code points), the ellipsis of a cut one included. */
const FIRST_SENTENCE_MAX = 120;

/** A Markdown mark at the start of a line: a heading's #s, a quote, a list item's bullet or number. */
const LINE_MARK = /^(#{1,6}|>|[-*+]|\d{1,9}[.)])(?:\s+|$)/;

/**
 * Where a sentence ends: a Chinese full stop, question or exclamation mark anywhere, an English one
 * only before whitespace or the end of the line, so file names, versions and decimals stay whole.
 */
const SENTENCE_END = /[。．？！]|[.?!](?=\s|$)/;

/**
 * The first sentence of a session's summary (kb/docs/server-api.md "会话的总结"): the session card
 * shows it and /agent/v1 gives it as summaryFirstSentence, both from here. Skips the YAML
 * frontmatter kb skill summaries start with and blank lines, takes the first line holding words
 * without its Markdown mark, and cuts it after its first sentence's end mark and to 120 characters.
 * null when the text holds no words.
 *
 * Frontmatter opens with a line `---` (after blank lines only) and closes with `---` or `...`; one
 * never closed takes the whole text, as gray-matter has it. Lines are read only as far as needed:
 * every session view works this out, and a summary may be 256 KB.
 */
export function firstSentence(text: string | null): string | null {
  if (text === null) return null;
  let frontmatter: 'maybe' | 'inside' | 'past' = 'maybe';
  for (const line of lines(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)) {
    if (frontmatter === 'inside') {
      if (/^(---|\.\.\.)\s*$/.test(line)) frontmatter = 'past';
      continue;
    }
    if (frontmatter === 'maybe' && line.trim() !== '') {
      frontmatter = line.trimEnd() === '---' ? 'inside' : 'past';
      if (frontmatter === 'inside') continue;
    }
    const words = withoutMark(line.trim());
    if (words) return cut(words);
  }
  return null;
}

function* lines(text: string): Generator<string> {
  const breaks = /\r\n|\r|\n/g;
  let start = 0;
  for (let found = breaks.exec(text); found; found = breaks.exec(text)) {
    yield text.slice(start, found.index);
    start = found.index + found[0].length;
  }
  yield text.slice(start);
}

function withoutMark(line: string): string {
  const mark = LINE_MARK.exec(line);
  if (!mark) return line;
  const rest = line.slice(mark[0].length);
  // A heading may close with #s too: "## 标题 ##".
  return (mark[1]!.startsWith('#') ? rest.replace(/(^|\s+)#+$/, '') : rest).trim();
}

function cut(line: string): string {
  const end = SENTENCE_END.exec(line);
  const sentence = end ? line.slice(0, end.index + 1) : line;
  const chars = Array.from(sentence);
  if (chars.length <= FIRST_SENTENCE_MAX) return sentence;
  const kept = chars.slice(0, FIRST_SENTENCE_MAX - 1).join('');
  return `${kept.trimEnd()}…`;
}
