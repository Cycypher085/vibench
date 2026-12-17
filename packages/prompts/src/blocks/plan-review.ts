import type { Annotation } from '@vibench/http';

// Sending the annotations to claude: deny the request without interrupt, so the turn goes on and
// claude revises the same plan file, then asks again (E10 in kb/docs/claude-code-behavior.md).
// The message is
//
//     {the comment on the plan as a whole}
//
//     > {quote of the first annotation, line 1}
//     > {line 2}
//     {its comment}
//
//     > {quote of the second annotation}
//     {its comment}
//
//   - The comment first and a blank line after it; without one the message starts with the first
//     annotation.
//   - Annotations in the order of start, one blank line between two.
//   - A quote is split at \n, blank lines at its start and end dropped, trailing whitespace of
//     every line dropped, and every line prefixed with "> " (a blank line inside becomes ">").
//     A selection across paragraphs or list items has the line breaks between the blocks in it.
//     The quote is the text of the plan as the page shows it, not what the user wrote.
//   - The comment of an annotation comes on the line after its quote.
//   - What the user wrote, the comments, goes out exactly as written, whitespace included. Nothing
//     is added at the end. No English sentence in front: this is the result of ExitPlanMode and
//     claude knows what it asked for.

/** What a revision reads of a review: what each annotation quotes and says, where it starts and ends, and the comment on the whole plan. */
export interface Revision {
  annotations: Pick<Annotation, 'quote' | 'start' | 'end' | 'comment'>[];
  comment?: string;
}

/** The reason the request is denied with, for a review that has passed checkReview. */
export function composeRevision(review: Revision): string {
  const annotations = [...review.annotations].sort((a, b) => a.start - b.start || a.end - b.end);
  const parts = annotations.map((annotation) => `${quoteBlock(annotation.quote)}\n${annotation.comment}`);
  return (review.comment === undefined ? parts : [review.comment, ...parts]).join('\n\n');
}

/** A quote as the revision shows it: a Markdown quote block. */
export function quoteBlock(quote: string): string {
  const lines = quote.split('\n').map((line) => line.trimEnd());
  const first = lines.findIndex((line) => line !== '');
  const last = lines.findLastIndex((line) => line !== '');
  return lines
    .slice(first, last + 1)
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n');
}
