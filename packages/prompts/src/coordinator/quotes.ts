import { isBlank } from '../text.ts';

// Entries the Router passes on by their IDs (`quote` of open_worker, message_worker and create_task): their
// words as written, after the Router's own.

export interface QuotedEntry {
  /** E:12 */
  id: string;
  /** The Worker whose reply it is; null: the user said it. */
  worker: string | null;
  text: string;
}

export function withQuotes(text: string, quotes: readonly QuotedEntry[]): string {
  if (!quotes.length) return text;
  const said = quotes.map(
    ({ id, worker, text }) => `${worker === null ? 'User' : `Worker ${worker}`} (${id}): ${text}`,
  );
  return [...(isBlank(text) ? [] : [text]), ...said].join('\n\n');
}
