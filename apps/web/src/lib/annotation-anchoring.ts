import type { Annotation } from './api/types.ts';

// Finding the annotations on a plan in the text the page renders now: an annotation is kept as
// `{quote, start, end}`, and the offsets are checked against the quote before a mark is drawn.

/** What an annotation is placed by. */
type Anchored = Pick<Annotation, 'id' | 'quote' | 'start' | 'end'>;

export interface Anchoring<T extends Anchored = Annotation> {
  /** In the same order; the moved ones are copies with their new offsets. */
  annotations: T[];
  /** The ids of annotations whose quote is nowhere in the text. */
  unplaced: string[];
  /** Some annotation was moved. */
  changed: boolean;
}

/**
 * Checks stored offsets against the text the page renders now, and moves the ones that no longer
 * point at their quote. The annotation library places a mark by its offsets alone, so an offset
 * that drifted (the rendering changed since the annotation was made) would mark the wrong words
 * without an error. For each annotation, in order:
 * 1. the text at its offsets is its quote: kept as it is;
 * 2. the quote occurs as it is: the occurrence nearest the old offset;
 * 3. the quote occurs once whitespace is left out on both sides (a quote across two list items
 *    carries a line break the rendering may no longer have): there, with the quote refreshed to
 *    what the text now says;
 * 4. nowhere: kept as it is and reported unplaced, to be listed but not marked.
 * `updatedAt` is not touched: this is a correction, not an edit.
 */
export function reanchor<T extends Anchored>(annotations: T[], text: string): Anchoring<T> {
  let changed = false;
  let folded: FoldedText | undefined;
  const unplaced: string[] = [];
  const placed = annotations.map((annotation) => {
    const { quote, start, end } = annotation;
    if (text.slice(start, end) === quote) return annotation;

    const exact = nearestOccurrence(text, quote, start);
    if (exact !== undefined) {
      changed = true;
      return { ...annotation, start: exact, end: exact + quote.length };
    }

    folded ??= foldWhitespace(text);
    const foldedQuote = quote.replace(/\s+/g, '');
    const foldedStart = nearestOccurrence(folded.text, foldedQuote, folded.foldedIndexAt(start));
    if (foldedStart !== undefined) {
      const from = folded.starts[foldedStart]!;
      const to = folded.starts[foldedStart + foldedQuote.length - 1]! + 1;
      changed = true;
      return { ...annotation, quote: text.slice(from, to), start: from, end: to };
    }
    unplaced.push(annotation.id);
    return annotation;
  });
  return { annotations: changed ? placed : annotations, unplaced, changed };
}

interface FoldedText {
  /** The text without its whitespace. */
  text: string;
  /** For each character left, its index in the text. */
  starts: number[];
  /** The index, without whitespace, of the first character at or after `index`. */
  foldedIndexAt: (index: number) => number;
}

function foldWhitespace(text: string): FoldedText {
  const starts: number[] = [];
  let folded = '';
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (/\s/.test(char)) continue;
    starts.push(index);
    folded += char;
  }
  return {
    text: folded,
    starts,
    foldedIndexAt: (index) => {
      let low = 0;
      let high = starts.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (starts[middle]! < index) low = middle + 1;
        else high = middle;
      }
      return low;
    },
  };
}

/** Where `needle` occurs in `haystack` nearest to `near`. */
function nearestOccurrence(haystack: string, needle: string, near: number): number | undefined {
  if (needle === '') return undefined;
  let best: number | undefined;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    if (best === undefined || Math.abs(at - near) < Math.abs(best - near)) best = at;
    // Occurrences only get farther from here on.
    if (at > near) break;
  }
  return best;
}
