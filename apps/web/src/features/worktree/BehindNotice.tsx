import { useState } from 'react';
import { CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { RebaseButton, RebaseOutcome, useRebase, type Rebase } from '@/features/worktree/RebaseButton.tsx';
import type { Issue } from '@/lib/api/types.ts';
import { behindNotice } from '@/lib/worktree.ts';

/**
 * On top of the issue column while the task branch is `BEHIND_NOTICE_MIN` or more commits behind its
 * target (Issue #77): how far, and to catch up before the plan is executed or more code is written,
 * with the worktree card's 快进到 <target> or Rebase (`rebase`). 先不 hides it on this page until the
 * branch falls further behind.
 */
export function BehindNotice({ issue, rebase }: { issue: Issue; rebase: Rebase }) {
  const notice = behindNotice(issue);
  const [dismissed, setDismissed] = useState<string>();
  if (!notice) return null;
  const key = `${issue.id}:${notice.behind}`;
  if (dismissed === key) return null;
  return (
    <div role="status" aria-label="worktree 落后">
      <CautionBox>
        <p className="font-bold">
          worktree 落后 {notice.target} {notice.behind} 个提交
        </p>
        <p className="mt-0.5">
          建议先{notice.fastForward ? `快进到 ${notice.target}` : ' rebase 到最新'}，再执行 plan
          或继续写代码，免得合并时冲突太多。
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <RebaseButton rebase={rebase} size="sm" />
          <Button variant="ghost" size="sm" onClick={() => setDismissed(key)}>
            先不
          </Button>
        </div>
        {rebase.block && <p className="mt-2 text-[0.8125rem]">{rebase.block}</p>}
      </CautionBox>
    </div>
  );
}

/**
 * In the execute-plan dialog, the same advice (Issue #77): a branch with no commits of its own is
 * fast-forwarded right here and the plan executed after; one that needs a rebase is done from the
 * worktree card, which stops the planning session.
 */
export function BehindCaution({ issue }: { issue: Issue }) {
  const rebase = useRebase(issue);
  const notice = behindNotice(issue);
  if (!notice) return <RebaseOutcome rebase={rebase} />;
  return (
    <div className="space-y-2">
      <CautionBox>
        <p className="font-bold">
          worktree 落后 {notice.target} {notice.behind} 个提交
        </p>
        <p className="mt-0.5">
          {notice.fastForward
            ? `建议先快进到 ${notice.target} 再执行，免得合并时冲突太多。`
            : '建议先取消，在 worktree 卡片上 rebase 到最新，再执行。'}
        </p>
        {notice.fastForward && (
          <div className="mt-3">
            <RebaseButton rebase={rebase} variant="secondary" size="sm" />
          </div>
        )}
        {notice.fastForward && rebase.block && <p className="mt-2 text-[0.8125rem]">{rebase.block}</p>}
      </CautionBox>
      <RebaseOutcome rebase={rebase} />
    </div>
  );
}
