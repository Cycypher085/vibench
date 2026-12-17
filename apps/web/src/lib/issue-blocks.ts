import type { WorktreeTag } from './worktree.ts';

// The blocks of the issue column as the block navigation in its header knows them (issue header
// plan「4. 区块导航」): which one is being read as the column scrolls, and what each says beside its
// name. Each block registers itself (features/workbench/block-nav.tsx); their order is the page's.

/** The blocks the navigation lists, each once; 待你处理 is the worktree's card while its directory is missing. */
export type BlockKey =
  | 'pending'
  | 'queue'
  | 'sessions'
  | 'usage'
  | 'worktree'
  | 'artifacts'
  | 'verification'
  | 'review'
  | 'info'
  | 'activity';

/**
 * How far under the column's top a block's top has to have come for it to be the one read. A block
 * jumped to stops 16px under it (its scroll margin), well past the line.
 */
export const READING_LINE = 48;

/**
 * The block being read, as an index of `tops` (each block's top in the column's content, in their
 * order): at the very top the first; scrolled to the end the last, which a short last block would
 * never bring up to the line; otherwise the last whose top is at or above the reading line
 * (`scrollTop` + READING_LINE). A column too short to scroll stays at the first. -1 without blocks.
 */
export function currentBlock(
  tops: readonly number[],
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): number {
  if (tops.length === 0) return -1;
  if (scrollTop <= 0) return 0;
  // Within a pixel of the end: a scroll can stop at a fraction short of it.
  if (scrollTop >= scrollHeight - clientHeight - 1) return tops.length - 1;
  const line = scrollTop + READING_LINE;
  let read = 0;
  tops.forEach((top, index) => {
    if (top <= line) read = index;
  });
  return read;
}

/** What the navigation says beside a block's name on a desktop (the blocks' own labels say the same). */
export const blockNotes = {
  /** 待你处理: how long it has waited (`formatSpan`), a space only before a figure: 等了 11 分钟, 等了不到 1 分钟. */
  waited: (span: string) => `等了${/^\d/.test(span) ? ' ' : ''}${span}`,
  /** 排队: its place, when known. */
  place: (position: number | null) => (position === null ? undefined : `第 ${position} 位`),
  /** The sessions, the activity. */
  rows: (count: number) => `${count} 条`,
  /** 产物. */
  batches: (count: number) => `共 ${count} 批`,
  /** The records of the verifications and the Code Reviews. */
  times: (count: number) => `共 ${count} 次`,
  /** The worktree, as its tag on the lists has it: ↑ahead ↓behind, * for uncommitted changes; nothing when even. */
  worktree: (tag: Pick<WorktreeTag, 'ahead' | 'behind' | 'dirty'> | undefined) => {
    if (!tag) return undefined;
    const said = [tag.ahead > 0 && `↑${tag.ahead}`, tag.behind > 0 && `↓${tag.behind}`, tag.dirty && '*'].filter(
      Boolean,
    );
    return said.length ? said.join(' ') : undefined;
  },
};
