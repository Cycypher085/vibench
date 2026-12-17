import type { BlockKey } from '@/lib/issue-blocks.ts';

// Where the issue brief and Issue 信息 send the reader in the issue column (issue header plan「5」
// 「6」): the block that acts on what they show. The column's block registry (`block-nav.tsx`)
// scrolls there; the worktree's is 待你处理 while its directory is missing.

/** The blocks the brief and Issue 信息 link to. */
export type IssueJump = Extract<BlockKey, 'pending' | 'queue' | 'sessions' | 'worktree'>;
