import type { SessionSummary } from './api/types.ts';

// The summary a session wrote itself, as the session pane's header shows it under the title (M2
// PRD「会话总结」, kb/docs/server-api.md「会话的总结」). Vibench never writes one: the server finds the
// file and reads it in. Its first sentence, on the session card, is the server's to work out
// (`firstSentence`, lib/session-card.ts `summarySentence`); the web neither cuts nor writes one.

/** none: never looked for, so there is only 查Reporter. A status the web does not know is `unknown`. */
export type SummaryState = 'none' | 'locating' | 'found' | 'not_found' | 'failed' | 'unknown';

const KNOWN = new Set(['locating', 'found', 'not_found', 'failed']);

export function summaryState(summary: SessionSummary | null): SummaryState {
  if (summary === null) return 'none';
  return KNOWN.has(summary.status) ? (summary.status as SummaryState) : 'unknown';
}

/**
 * A YAML frontmatter at the head of the text, as the kb skill begins its files, kept apart so that
 * the fold begins with what the summary says: blank lines, then `---`, up to the next line of `---`
 * or `...`, the whole text when none ends it (the server's rule for the first sentence). The two
 * parts put together are the text exactly.
 */
export function splitFrontmatter(text: string): { frontmatter: string | null; body: string } {
  const lines = text.split(/(?<=\n)/);
  let first = 0;
  while (first < lines.length && lines[first]!.replace(/^﻿/, '').trim() === '') first += 1;
  if (first === lines.length || lines[first]!.replace(/^﻿/, '').trim() !== '---')
    return { frontmatter: null, body: text };
  for (let end = first + 1; end < lines.length; end += 1) {
    const line = lines[end]!.trim();
    if (line !== '---' && line !== '...') continue;
    const cut = lines.slice(0, end + 1).join('').length;
    return { frontmatter: text.slice(0, cut), body: text.slice(cut) };
  }
  return { frontmatter: text, body: '' };
}

/** A summary longer than this is folded to its first lines, and opens on request. */
const FOLD_LINES = 4;
const FOLD_CHARS = 300;

/**
 * There is more than the fold shows: a frontmatter (shown only opened), or a long text. A file with
 * nothing but a frontmatter is not folded: the frontmatter is all there is to show.
 */
export function summaryFolds(frontmatter: string | null, body: string): boolean {
  if (body.trim() === '') return false;
  const lines = body.split('\n').filter((line) => line.trim() !== '').length;
  return frontmatter !== null || lines > FOLD_LINES || body.length > FOLD_CHARS;
}
