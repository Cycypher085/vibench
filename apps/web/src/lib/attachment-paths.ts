// The words a Worker got, as its session shows them (KI-162). The server sent each attached file as its
// path on the device (@vibench/prompts' renderWithAttachments: `[Image: /…]`, `[File: /…]`, an Issue
// session's natively sent image `[Image #1: /…]`), and listed the files the words do not mention after
// a line of its own. Read here into the words as written and the files by name; nothing is lost: every
// part keeps what it came from, so putting them back gives the text.

/** A file the words name by its path on the device. */
export interface FileRef {
  kind: 'file';
  /** The last part of the path: the file's name. */
  name: string;
  path: string;
  image: boolean;
  /** The reference as it came, `[Image: /…]`. */
  ref: string;
}

export type WordsPart = { kind: 'text'; text: string } | FileRef;

/** The delivery root is configurable. Only the last three segments identify a snapshot. */
export function coordinatorFileId(path: string, coordinatorId: string): string | undefined {
  const [scope, id, name] = path.split('/').slice(-3);
  if (path.startsWith('/') && scope === coordinatorId && id && /^cfl_[a-zA-Z0-9_-]+$/.test(id) && name) return id;
}

export interface WordsWithFiles {
  /** The words, the files they mention in their places. */
  parts: WordsPart[];
  /** The files listed after the words, the server's line before them left out. */
  listed: FileRef[];
}

/** The server's line before the files the words do not mention (@vibench/prompts' UNREFERENCED_ATTACHMENTS). */
const LISTED = '\n\nAttachments not referenced above:\n';

const REF = /\[(Image(?: #\d+)?|File): (\/[^\]\n]*)\]/g;

export function attachmentPathParts(text: string): WordsWithFiles {
  const at = text.lastIndexOf(LISTED);
  if (at >= 0) {
    const listed = listedFiles(text.slice(at + LISTED.length));
    if (listed) return { parts: wordParts(text.slice(0, at)), listed };
  }
  return { parts: wordParts(text), listed: [] };
}

export function wordParts(text: string): WordsPart[] {
  const parts: WordsPart[] = [];
  let from = 0;
  for (const match of text.matchAll(REF)) {
    const file = fileRef(match);
    if (!file) continue;
    if (match.index > from) parts.push({ kind: 'text', text: text.slice(from, match.index) });
    parts.push(file);
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({ kind: 'text', text: text.slice(from) });
  return parts;
}

/** The lines after the server's line, when every one is a file; undefined otherwise. */
function listedFiles(rest: string): FileRef[] | undefined {
  const files: FileRef[] = [];
  for (const line of rest.split('\n')) {
    const match = [...line.matchAll(REF)][0];
    const file = match && match.index === 0 && match[0].length === line.length ? fileRef(match) : undefined;
    if (!file) return undefined;
    files.push(file);
  }
  return files;
}

function fileRef(match: RegExpMatchArray): FileRef | undefined {
  const path = match[2]!;
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (name === '') return undefined;
  return { kind: 'file', name, path, image: match[1]!.startsWith('Image'), ref: match[0] };
}
