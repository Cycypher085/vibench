// A diff as the viewer colours it: each line is the file's head, a hunk's head, an added line, a
// removed one, or anything else. By the line's first characters only; nothing is parsed.

export interface DiffLine {
  kind: 'add' | 'del' | 'hunk' | 'meta' | 'plain';
  text: string;
}

function kindOf(line: string): DiffLine['kind'] {
  if (['+++', '---', 'diff ', 'index '].some((head) => line.startsWith(head))) return 'meta';
  if (line.startsWith('@@')) return 'hunk';
  if (line.startsWith('+')) return 'add';
  return line.startsWith('-') ? 'del' : 'plain';
}

/** The lines of `text`, each with its kind; joined by a line break they are `text` again. */
export function diffLines(text: string): DiffLine[] {
  return text.split('\n').map((line) => ({ kind: kindOf(line), text: line }));
}
