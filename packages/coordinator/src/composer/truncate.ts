import { omittedNote } from '@vibench/prompts';

// Cutting long contents for the Router (kb/plans/coordinator/coordinator-loop.md「Composer」截断): the
// user's words are never cut; anything else longer than the limit, counted in Unicode code points,
// keeps its first quarter of the limit and the rest from its end, with a note in the middle of how
// much was left out (the note is not counted). A list line is the first sentence, by another rule; a
// call of the Router's is not sentences, its line is the call clipped to the line limit.

export function cut(text: string, limit: number): string {
  const points = Array.from(text);
  if (points.length <= limit) return text;
  const head = Math.floor(limit / 4);
  const tail = limit - head;
  return `${points.slice(0, head).join('')}\n${omittedNote(points.length - limit)}\n${points.slice(points.length - tail).join('')}`;
}

/** A list line keeps this many code points of the first sentence at most. */
export const LINE_LIMIT = 160;

/**
 * The first sentence, on one line: up to the first end of a sentence (. ! ? and their full-width
 * forms, followed by a space or the end) or the first line break, at most LINE_LIMIT code points.
 */
export function firstSentence(text: string): string {
  const trimmed = text.trimStart();
  const end = /[.!?](?=\s|$)|[。！？]|\n/u.exec(trimmed);
  const sentence = (end ? trimmed.slice(0, end.index + (end[0] === '\n' ? 0 : end[0].length)) : trimmed).trimEnd();
  return clip(sentence);
}

/** At most limit code points, the last of them … when it was longer. */
export function clip(line: string, limit = LINE_LIMIT): string {
  const points = Array.from(line);
  return points.length <= limit ? line : `${points.slice(0, limit - 1).join('')}…`;
}
