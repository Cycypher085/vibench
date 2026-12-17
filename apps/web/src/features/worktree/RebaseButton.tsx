import { useMutation } from '@tanstack/react-query';
import { FastForward, GitCompareArrows } from 'lucide-react';
import { useState } from 'react';
import { useDevices } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { NoticeLine, noticeOf, type Notice } from '@/components/desk-notice.tsx';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client.ts';
import type { Issue } from '@/lib/api/types.ts';
import { releaseBlock } from '@/lib/main-branch.ts';
import { canFastForward, rebaseBlock, rebaseLabel, worktreeOf } from '@/lib/worktree.ts';

/** Git said otherwise than the last look: the branch has commits of its own or uncommitted changes. */
const STALE = new Set(['worktree_not_fast_forward', 'worktree_dirty']);

/** Not faults: nothing happened, and it can be tried again later. */
const CAUTIONS = new Set(['dispatcher_offline', 'issue_lifecycle_busy', 'worktree_busy']);

/** What the button next to 合并 does (Issue #77), shared by the places that show it. */
export interface Rebase {
  /** 快进到 main, or Rebase. */
  label: string;
  fastForward: boolean;
  /** Why it cannot be pressed now: said next to it. */
  block: string | undefined;
  pending: boolean;
  /** What the last fast-forward did, or why it did not. */
  outcome: { done: string } | { failed: Notice } | undefined;
  dismiss: () => void;
  press: () => void;
}

/**
 * 快进 or Rebase for a worktree issue behind its target. With no commits of its own and nothing
 * uncommitted the server moves the branch there, no agent, no session (held back while an agent
 * works or a Reporter reports, as the server is). Otherwise `onRebase` opens the rebase dialog; so
 * does a fast-forward git turned down, the last look being old (409 worktree_not_fast_forward,
 * worktree_dirty), while the card looks again. Without `onRebase` that refusal is said instead.
 */
export function useRebase(issue: Issue, onRebase?: () => void): Rebase {
  const devices = useDevices();
  const worktree = worktreeOf(issue);
  const master = devices.data?.find((device) => device.id === worktree?.deviceId);
  const fastForward = worktree !== null && canFastForward(worktree);
  const [outcome, setOutcome] = useState<Rebase['outcome']>();
  const mutation = useMutation({
    mutationFn: () => api.fastForwardWorktree(issue.id),
    onMutate: () => setOutcome(undefined),
    onSuccess: (next: Issue) => {
      const behind = worktree?.observation?.behind ?? 0;
      sync.storeIssue(next);
      setOutcome({ done: `已快进到 ${worktree?.target}，跟上了 ${behind} 个提交。` });
    },
    onError: (error) => {
      if (error instanceof ApiError && STALE.has(error.code)) {
        void api.refreshWorktree(issue.id).then(
          (next) => sync.storeIssue(next),
          () => undefined,
        );
        if (onRebase) return onRebase();
        setOutcome({
          failed: {
            tone: 'caution',
            title: '不能快进',
            detail: error.message,
            note: '任务分支已经有自己的提交或未提交的改动，要在 worktree 卡片上 rebase。',
          },
        });
        return;
      }
      const notice = noticeOf('没有快进', error, master?.name);
      setOutcome({
        failed: error instanceof ApiError && CAUTIONS.has(error.code) ? { ...notice, tone: 'caution' } : notice,
      });
    },
  });
  const busy =
    fastForward && releaseBlock(issue) ? 'Agent 正在工作或 Reporter 正在整理，等它停下来再快进。' : undefined;
  return {
    label: worktree ? rebaseLabel(worktree) : 'Rebase',
    fastForward,
    block: rebaseBlock(issue, master?.online) ?? busy,
    pending: mutation.isPending,
    outcome,
    dismiss: () => setOutcome(undefined),
    press: () => (fastForward ? mutation.mutate() : onRebase?.()),
  };
}

/** 快进到 <target> or Rebase; held back while `rebase.block`, which the place showing it says. */
export function RebaseButton({
  rebase,
  variant = 'default',
  size,
}: {
  rebase: Rebase;
  variant?: 'default' | 'secondary';
  size?: 'sm';
}) {
  return (
    <Button
      variant={variant}
      size={size}
      onClick={rebase.press}
      disabled={rebase.block !== undefined || rebase.pending}
    >
      {rebase.fastForward ? <FastForward /> : <GitCompareArrows />}
      {rebase.pending ? '快进中…' : rebase.label}
    </Button>
  );
}

/** What the last fast-forward did, or why it did not, under the button. */
export function RebaseOutcome({ rebase }: { rebase: Rebase }) {
  const { outcome } = rebase;
  if (!outcome) return null;
  if ('failed' in outcome) return <NoticeLine notice={outcome.failed} onDismiss={rebase.dismiss} />;
  return (
    <p role="status" className="text-[0.8125rem] text-muted-foreground">
      {outcome.done}
    </p>
  );
}
