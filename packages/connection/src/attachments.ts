// Issue attachments: the rules Web and Server both follow. Web names a file and writes its placeholder
// into the description; Server checks the name on upload, binds it on save and, at start, swaps every
// placeholder for the file's path on the device. No dependencies, so it runs in the browser.

/** The largest file one attachment can be. Equal to the Server's authenticated body limit. */
export const ATTACHMENT_MAX_BYTES = 16 * 1024 * 1024;
/** The most attachments one Issue can have. */
export const ATTACHMENTS_PER_ISSUE = 20;
/** Names are cut to this many characters (code points)… */
export const ATTACHMENT_NAME_MAX_CHARS = 120;
/** …and this many UTF-8 bytes, leaving room for `.part` within a file system's 255. */
export const ATTACHMENT_NAME_MAX_BYTES = 240;

const UNSAFE = /[/\\[\]|\u0000-\u001f\u007f]/g;
const PLACEHOLDER = /!\[\[([^[\]\n|]+)\]\]/g;
const MAX_EXTENSION_CHARS = 16;

export interface Placeholder {
  name: string;
  /** Index of the `!`. */
  start: number;
  /** Index just past the closing `]]`. */
  end: number;
}

/**
 * A file name made safe to be the last segment of a path and to sit inside a placeholder: trimmed,
 * with path separators, brackets, `|` and control characters turned into `-`, cut to the limits with
 * the extension kept. Empty, `.` and `..` become `file`. Applying it twice changes nothing.
 */
export function attachmentName(raw: string): string {
  const name = raw.trim().replace(UNSAFE, '-');
  if (isReserved(name)) return 'file';
  const { stem, extension } = splitExtension(name);
  // Cutting can leave one too: `.`, a long run of spaces, then more.
  const fitted = fit(stem, extension);
  return isReserved(fitted) ? 'file' : fitted;
}

/** Not a file's name: nothing, the directory itself, its parent. */
function isReserved(name: string): boolean {
  return name === '' || name === '.' || name === '..';
}

/** True when the name is exactly what `attachmentName` makes of it. */
export function isAttachmentName(name: string): boolean {
  return attachmentName(name) === name;
}

/** The name, or the first of `image-2.png`, `image-3.png`… that is not taken. Case-sensitive. */
export function uniqueAttachmentName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  const { stem, extension } = splitExtension(name);
  for (let n = 2; ; n++) {
    const candidate = fit(stem, `-${n}${extension}`);
    if (!used.has(candidate)) return candidate;
  }
}

export function attachmentPlaceholder(name: string): string {
  return `![[${name}]]`;
}

/** Every `![[name]]` whose name is one of `names`, in order. Other `![[…]]` are plain text. */
export function findPlaceholders(text: string, names: Iterable<string>): Placeholder[] {
  const known = new Set(names);
  if (known.size === 0) return [];
  const found: Placeholder[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1]!;
    if (known.has(name)) found.push({ name, start: match.index, end: match.index + match[0].length });
  }
  return found;
}

function splitExtension(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return { stem: name, extension: '' };
  const extension = name.slice(dot);
  if (Array.from(extension).length > MAX_EXTENSION_CHARS) return { stem: name, extension: '' };
  return { stem: name.slice(0, dot), extension };
}

/** `stem + suffix`, with the stem cut by whole code points until both limits hold. */
function fit(stem: string, suffix: string): string {
  const points = Array.from(stem);
  const suffixChars = Array.from(suffix).length;
  const suffixBytes = utf8Length(suffix);
  let chars = points.length;
  let bytes = utf8Length(stem);
  while (
    chars > 0 &&
    (chars + suffixChars > ATTACHMENT_NAME_MAX_CHARS || bytes + suffixBytes > ATTACHMENT_NAME_MAX_BYTES)
  ) {
    bytes -= utf8Length(points[--chars]!);
  }
  if (chars === points.length) return stem + suffix;
  return (points.slice(0, chars).join('') + suffix).trimEnd();
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}
