import { quoteBlock } from '../blocks/plan-review.ts';

/**
 * A message replied to, a passage of an Artifact or of a file that went along with it, an item of an acceptance page,
 * or an Artifact as a whole.
 */
type Reference =
  | { to: string; from: string; excerpt: string }
  | { to: string; quote: string; text: string; file?: string }
  | { to: string; item: string; title: string; text: string }
  | { to: string; text: string };

interface Verdict {
  artifact: string;
  verdict: 'lgtm' | 'shelved';
}

/**
 * Only the labels and the quoted context are generated. Keep all of the user's text verbatim. What they did with
 * a file comes before what they wrote on it.
 */
export function composePointedMessage(
  text: string,
  refs: readonly Reference[] = [],
  review: readonly Verdict[] = [],
): string {
  if (!refs.length && !review.length) return text;
  const line = (words: string) => words.replace(/\s+/gu, ' ').trim();
  const parts = text ? [text] : [];
  for (const { artifact, verdict } of review)
    parts.push(verdict === 'lgtm' ? `[System: LGTM on ${artifact}]` : `[System: the user shelved ${artifact}]`);
  for (const ref of refs) {
    if ('excerpt' in ref)
      parts.push(`[System: reply to ${ref.to} from ${ref.from}, excerpt below]\n${quoteBlock(ref.excerpt)}`);
    else if ('quote' in ref) {
      const file = ref.file === undefined ? '' : `, ${line(ref.file)}`;
      parts.push(
        `[System: annotation on ${ref.to}${file}, selected text below]\n${quoteBlock(ref.quote)}\n${ref.text}`,
      );
    } else if ('item' in ref)
      parts.push(`[System: comment on ${ref.item} of ${ref.to}, “${line(ref.title)}”]\n${ref.text}`);
    else parts.push(`[System: comment on ${ref.to} as a whole]\n${ref.text}`);
  }
  return parts.join('\n\n');
}
