import { and, eq, inArray } from 'drizzle-orm';
import { entryId, entrySeq } from '../entry-id.ts';
import { visibleToRouter } from '../entries.ts';
import { CoordinatorsError, type Tx } from '../host.ts';
import { isMarkdown } from '../files/acceptance-page.ts';
import { crdArtifacts, crdEntries } from '../schema.ts';
import { artifactFile, parseArtifactId } from './artifacts.ts';
import { pageAt } from './pages.ts';

/**
 * What a message of the user is about: a message replied to, a passage of an Artifact, one as a whole, or an item
 * of an acceptance page. file: the passage is in this Markdown file that went along with the version, by its path
 * there; without it, in the main file.
 */
export type MessageRef =
  | { to: string }
  | { to: string; quote: string; text: string; file?: string }
  | { to: string; text: string }
  | { to: string; item: string; text: string };

export function artifactExists(tx: Tx, id: string, key: string) {
  const ref = parseArtifactId(key);
  if (!ref?.version) return false;
  const a = crdArtifacts;
  return !!tx
    .select({ n: a.n })
    .from(a)
    .where(and(eq(a.coordinatorId, id), eq(a.n, ref.n), eq(a.version, ref.version)))
    .get();
}

/** Recheck visibility on every read. A pending message can still be cancelled after a reply was written. */
export function replyTargets(tx: Tx, id: string, refs: MessageRef[]) {
  const seqs = refs.flatMap(({ to }) => entrySeq(to) ?? []);
  const e = crdEntries;
  const rows = seqs.length
    ? tx
        .select()
        .from(e)
        .where(and(eq(e.coordinatorId, id), inArray(e.seq, seqs), visibleToRouter()))
        .all()
    : [];
  return new Map(rows.map((row) => [entryId(row.seq), row]));
}

export function messageLinks(tx: Tx, id: string, refs: MessageRef[]) {
  if (refs.length > 50) throw new CoordinatorsError('invalid_message', '一条消息最多带 50 项指向');
  const entries = replyTargets(tx, id, refs);
  const links = new Set<string>();
  for (const ref of refs) {
    if ('text' in ref) {
      const annotation = 'quote' in ref;
      if (annotation && (!ref.quote.trim() || ref.quote.length > 2000))
        throw new CoordinatorsError('invalid_message', '引文不能为空或超过 2,000 个字符');
      if (!ref.text.trim() || ref.text.length > 8192)
        throw new CoordinatorsError(
          'invalid_message',
          annotation ? '批注不能为空或超过 8,192 个字符' : '意见不能为空或超过 8,192 个字符',
        );
      if (entries.has(ref.to) || (!links.has(ref.to) && !artifactExists(tx, id, ref.to)))
        throw new CoordinatorsError('invalid_message', '指定的 Artifact 版本不存在');
      if ('item' in ref && !pageAt(tx, id, ref.to)?.page.items.some((item) => item.id === ref.item))
        throw new CoordinatorsError('invalid_message', `${ref.to} 上没有 ${ref.item} 这一项`);
      if ('file' in ref && ref.file !== undefined) {
        if (!artifactFile(tx, id, ref.to, ref.file))
          throw new CoordinatorsError('invalid_message', `${ref.to} 没有附带 ${ref.file}`);
        if (!isMarkdown(ref.file))
          throw new CoordinatorsError('invalid_message', `${ref.file} 不是 Markdown，不能选一段写批注`);
      }
    } else if (!entries.has(ref.to)) {
      throw new CoordinatorsError('invalid_message', '回复的消息不存在');
    }
    links.add(ref.to);
  }
  return [...links];
}
