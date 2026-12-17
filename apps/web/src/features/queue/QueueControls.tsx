import { useMutation } from '@tanstack/react-query';
import { Hourglass } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useDeviceName, useIssue } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { type Notice, NoticeLine, noticeOf, startNotice } from '@/components/desk-notice.tsx';
import { Plate } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { IssueSection } from '@/features/workbench/IssueSection.tsx';
import { useWorkbenchFrame } from '@/features/workbench/workbench-context.ts';
import type { Issue, IssueItemVersion } from '@/lib/api/types.ts';
import { blockNotes } from '@/lib/issue-blocks.ts';
import { holderLabel, holderState, queuedVersion, queuePlace, queueStarts, runNowConfirm } from '@/lib/main-branch.ts';

// The main branch held and queued for (kb/docs/web/workbench.md「主分支」): the queue notice in the
// issue column; the queued version in the plan review's strip. The header's badges and the queue
// card, where a holder releases it, are QueueBadge.tsx and QueueCard.tsx.

/** 立即开始 and 取消排队 of a queued issue, with what came of them. 立即开始 asks first. */
function useQueueActions(issue: Issue) {
  const [notice, setNotice] = useState<Notice>();
  // Where the entry starts, while it is queued: a privacy prompt or an unexpected error there names that device.
  const device = useDeviceName(issue.run.queue?.deviceId);
  const now = useMutation({
    mutationFn: () => api.runQueuedNow(issue.id),
    onMutate: () => setNotice(undefined),
    onSuccess: (result) => {
      sync.storeIssue(result.issue);
      setNotice(startNotice(result, '开始', device));
    },
    onError: (error) => setNotice(noticeOf('没有开始', error, device)),
  });
  const cancel = useMutation({
    mutationFn: () => api.cancelQueue(issue.id),
    onMutate: () => setNotice(undefined),
    onSuccess: (back) => sync.storeIssue(back),
    onError: (error) => setNotice(noticeOf('没有取消排队', error)),
  });
  const ask = () =>
    setNotice({
      tone: 'caution',
      title: '立即开始',
      note: issue.run.queue ? runNowConfirm(issue.run.queue) : undefined,
      confirm: { label: '仍然立即开始', run: () => now.mutate() },
    });
  return { notice, dismiss: () => setNotice(undefined), now, cancel, ask, busy: now.isPending || cancel.isPending };
}

/**
 * 排队 in the issue column while the issue waits for the main branch: what it will do, its place
 * and whom it waits for (in its label, then one line each; every issue a link to it), 立即开始 and 取消排队.
 */
export function QueueNotice({ issue }: { issue: Issue }) {
  const queue = issue.run.queue;
  const actions = useQueueActions(issue);
  const { links } = useWorkbenchFrame();
  if (issue.run.status !== 'waiting' || !queue || queue.failure) return null;
  return (
    <IssueSection
      id="issue-queue"
      title="排队"
      mark={<Hourglass />}
      block={{ key: 'queue', note: blockNotes.place(queue.position) }}
      note={
        // leading-normal: the label's line is leading-none and clips (truncate), which would cut the links' underline.
        <span className="leading-normal">
          {queuePlace(queue)}
          {queue.blockers.length > 0 && ' · 等 '}
          {queue.blockers.map((holder, index) => (
            <span key={holder.id}>
              {index > 0 && '、'}
              <Link to={links.issue(holder.id)} className="underline decoration-input underline-offset-4 hover:decoration-foreground">
                #{holder.number}
              </Link>
            </span>
          ))}
        </span>
      }
    >
      <p className="text-[0.9375rem] leading-relaxed">{queueStarts(queue)}</p>
      {queue.blockers.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[0.8125rem] leading-relaxed">
          {queue.blockers.map((holder) => (
            <li key={holder.id} className="wrap-anywhere">
              <Link to={links.issue(holder.id)} className="underline decoration-input underline-offset-4 hover:decoration-foreground">
                {holderLabel(holder)}
              </Link>
              {` · ${holderState(holder)}`}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={actions.ask} disabled={actions.busy}>
          {actions.now.isPending ? '开始中…' : '立即开始'}
        </Button>
        <Button variant="secondary" onClick={() => actions.cancel.mutate()} disabled={actions.busy}>
          {actions.cancel.isPending ? '取消中…' : '取消排队'}
        </Button>
      </div>
      {actions.notice && <NoticeLine notice={actions.notice} onDismiss={actions.dismiss} />}
    </IssueSection>
  );
}

/**
 * The plan review's 执行 Plan, or, while this version is queued to be executed, 已排队 · 第 N 位 with
 * 取消排队 and 立即执行 beside it. Sending the review back cancels the queue, and the strip says so.
 */
export function QueuedExecution({
  issueId,
  version,
  compact,
  disabled,
  onExecute,
}: {
  issueId: string;
  version: IssueItemVersion;
  compact: boolean;
  disabled: boolean;
  onExecute: () => void;
}) {
  const issue = useIssue(issueId).data;
  if (!issue || queuedVersion(issue) !== version.version) {
    return (
      <Button type="button" variant="secondary" size={compact ? 'sm' : 'default'} disabled={disabled} onClick={onExecute}>
        执行 Plan
      </Button>
    );
  }
  return <QueuedButtons issue={issue} compact={compact} />;
}

function QueuedButtons({ issue, compact }: { issue: Issue; compact: boolean }) {
  const actions = useQueueActions(issue);
  const size = compact ? 'sm' : 'default';
  return (
    <>
      <span data-queued-execution className="flex flex-col">
        <Plate>已排队{issue.run.queue?.position ? ` · 第 ${issue.run.queue.position} 位` : ''}</Plate>
        <span className="mt-0.5 text-[0.6875rem] text-muted-foreground">发送批注会取消排队</span>
      </span>
      <Button type="button" variant="secondary" size={size} onClick={() => actions.cancel.mutate()} disabled={actions.busy}>
        取消排队
      </Button>
      <Button type="button" variant="secondary" size={size} onClick={actions.ask} disabled={actions.busy}>
        立即执行
      </Button>
      {actions.notice && (
        <div className="w-full">
          <NoticeLine notice={actions.notice} onDismiss={actions.dismiss} />
        </div>
      )}
    </>
  );
}
