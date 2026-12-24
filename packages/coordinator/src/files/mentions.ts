import { type PathBase, resolvePath } from './paths.ts';

// The paths a Worker's reply mentions (kb/plans/coordinator/artifacts.md「回复里提到的文件」, D272):
// candidates from inline code, Markdown link targets and the words of the rest; those that look like a
// path, cleaned of what surrounds them, made absolute against the Worker's directory, once each, in the
// order they appear, at most the limit. Whether one is a file is the device's to say.

const INLINE_CODE = /(?<!`)`([^`\n]+)`(?!`)/g;
const LINK = /\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"\n]*")?\s*\)/g;
const LEADING = /^[([{「『《“‘"'`<]+/u;
const TRAILING = /[)\]}」』》”’"'`>.,;:!?。，、；：！？…]+$/u;
const LINE = /:\d+(?::\d+)?$/;
const EXTENSION = /\.[A-Za-z0-9_-]+$/;

/** What surrounds a path in prose taken off: brackets, quotes, punctuation after it, `:line` or `:line:col`. */
function clean(candidate: string): string {
  let previous: string;
  let text = candidate;
  do {
    previous = text;
    text = text.replace(LEADING, '').replace(TRAILING, '').replace(LINE, '');
  } while (text !== previous);
  return text;
}

/** quoted: inline code or a link target, where a file name alone (`report.html`) counts too. */
function looksLikePath(text: string, quoted: boolean): boolean {
  if (!text || text.includes('://')) return false;
  if (text.startsWith('/') || text.startsWith('~/') || text.startsWith('./') || text.startsWith('../')) return true;
  const slash = text.lastIndexOf('/');
  return (slash >= 0 || (quoted && !/\s/.test(text))) && EXTENSION.test(text.slice(slash + 1)) && !/^\.+$/.test(text);
}

/** What looks like a path in the text, as written, in the order it appears. */
function candidates(text: string): string[] {
  const found: { at: number; text: string; quoted?: boolean }[] = [];
  // Inline code and link targets first; their spans are blanked so the words of the rest do not take them again.
  let rest = text;
  const blank = (from: number, length: number) => {
    rest = rest.slice(0, from) + ' '.repeat(length) + rest.slice(from + length);
  };
  for (const match of text.matchAll(INLINE_CODE)) {
    const code = match[1]!;
    found.push({ at: match.index, text: code.trim(), quoted: true });
    for (const word of code.matchAll(/\S+/g)) found.push({ at: match.index, text: word[0] });
    blank(match.index, match[0].length);
  }
  for (const match of rest.matchAll(LINK)) {
    found.push({ at: match.index, text: match[1]!, quoted: true });
    blank(match.index, match[0].length);
  }
  for (const word of rest.matchAll(/\S+/g)) found.push({ at: word.index, text: word[0] });
  found.sort((a, b) => a.at - b.at);
  return found.flatMap((candidate) => {
    const cleaned = clean(candidate.text);
    return looksLikePath(cleaned, candidate.quoted ?? false) ? [cleaned] : [];
  });
}

/** The paths a reply mentions, absolute and normalized, in the order they appear, at most limit. */
export function mentionedPaths(text: string, options: PathBase & { limit: number }): string[] {
  const paths: string[] = [];
  for (const candidate of candidates(text)) {
    if (paths.length >= options.limit) break;
    const path = resolvePath(candidate, options);
    if (path && !path.includes('://') && !paths.includes(path)) paths.push(path);
  }
  return paths;
}

/** Where an absolute or `~/` path begins with no space before it, as in Chinese text; never inside a URL. */
const GLUED = /(?<![\w/.~-]|:\/\/\S*)(?=~?\/(?!\/))/g;

/** Whether the text names a path on the device, written absolute, in one of the directories or under `~/`. */
export function mentionsDevicePath(text: string, directories: string[]): boolean {
  return candidates(text.replace(GLUED, ' ')).some((path) => {
    if (path.startsWith('~/')) return true;
    const absolute = path.startsWith('/') && resolvePath(path, { cwd: '/' });
    return absolute && directories.some((directory) => absolute.startsWith(directory + '/'));
  });
}
