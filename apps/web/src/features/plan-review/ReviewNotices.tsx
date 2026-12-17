import { isDeliveryUnknown, submitFailure } from '@/lib/delivery.ts';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { ApiError } from '@/lib/api/client.ts';
import { Button } from '@/components/ui/button';
import type { IssueItem, IssueItemVersion } from '@/lib/api/types.ts';
import { cannotSendBack, isNotPending, type Review, sendCheck } from '@/lib/plan-review.ts';
import type { ReactNode } from 'react';
import type { ReviewDraft } from './use-review-draft.ts';
import { VersionRail } from './VersionRail.tsx';

/**
 * What stands above the plan: the other versions, why what was written did not get to the server,
 * and while the plan waits what the page is for.
 */
export function ReviewNotices({
  issueId,
  item,
  version,
  pending,
  draft,
  sendError,
  versionLink,
  executeHere = false,
  removal,
}: {
  issueId: string;
  item: IssueItem;
  version: IssueItemVersion;
  pending: boolean;
  draft: ReviewDraft;
  /** Why sending the review failed, if it did. */
  sendError: Error | null;
  /** The address of another version; the review page's own when not given. */
  versionLink?: (number: number) => string;
  /** 执行 Plan is offered on this page, not only on the issue page. */
  executeHere?: boolean;
  /** Asking whether to delete the plan, and why it was not. */
  removal?: ReactNode;
}) {
  const failed = submitFailure(sendError, '没有发出去');
  return (
    <>
      <VersionRail issueId={issueId} item={item} version={version} versionLink={versionLink} />
      {removal}
      {draft.save.kind === 'failed' && (pending || isNotPending(draft.save.error)) && (
        <ApiFault error={draft.save.error} title="批注没有保存">
          {pending ? (
            <>
              <p className="w-full text-[0.8125rem] leading-relaxed">写的内容还在这个页面上，再改一处会再保存一次。</p>
              <Button type="button" variant="secondary" size="sm" onClick={draft.retry}>
                再试一次
              </Button>
            </>
          ) : (
            <p className="w-full text-[0.8125rem] leading-relaxed">
              这一版已经不在等待，不能再保存。写的内容还在这个页面上。
            </p>
          )}
        </ApiFault>
      )}
      {sendError instanceof ApiError && sendError.code === 'answer_submitting' ? (
        <div role="alert">
          <CautionBox>
            <p className="font-bold">没有发出去</p>
            <p className="whitespace-pre-wrap">{sendError.message}</p>
            <p className="mt-1 text-[0.8125rem]">
              {pending ? '批注和整体意见都还在，可以稍后再发送。' : '批注和整体意见都还在这个页面上。'}
            </p>
          </CautionBox>
        </div>
      ) : isDeliveryUnknown(sendError) ? (
        <div role="alert">
          <CautionBox>
            <p className="font-bold">不确定送到没有</p>
            <code className="text-xs">{sendError.code}</code>
            <pre className="mt-0.5 max-h-24 overflow-auto font-mono text-xs break-words whitespace-pre-wrap">{[sendError.message, sendError.detail].filter(Boolean).join('\n')}</pre>
            <p className="mt-1 text-[0.8125rem]">
              {pending ? '批注和整体意见都还在。Agent 可能已经收到：先到 Issue 页看它之后有没有回应（改 plan 或提问），没有再发送。' : '批注和整体意见都还在这个页面上。'}
            </p>
          </CautionBox>
        </div>
      ) : sendError && (
        <ApiFault error={sendError} title={failed.title}>
          <p className="w-full text-[0.8125rem] leading-relaxed">
            {failed.reason}
            {pending ? '批注和整体意见都还在，可以再发送。' : '批注和整体意见都还在这个页面上。'}
          </p>
        </ApiFault>
      )}
      {pending && <Hint review={draft.review} executeHere={executeHere} sourceGone={cannotSendBack(version)} />}
    </>
  );
}

/**
 * What the page is for, until something is written; then what of it will not go out. `sourceGone`:
 * the session that submitted the version was deleted, so it cannot be sent back.
 */
function Hint({ review, executeHere, sourceGone }: { review: Review; executeHere: boolean; sourceGone?: string }) {
  if (sourceGone) {
    return (
      <p className="text-[0.8125rem] leading-relaxed font-semibold text-caution-ink">
        {sourceGone}。觉得没问题时，{executeHere ? '点上面的执行 Plan' : '到 Issue 页上执行'}；要改 plan，新建一条会话。
      </p>
    );
  }
  const empty = review.annotations.length === 0 && review.comment === '';
  const { note } = sendCheck(review);
  if (empty) {
    return (
      <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        选中正文里的任意一段文字，就能写批注。发送后 Agent 会按批注和整体意见改 plan；觉得没问题时，{executeHere ? '点上面的执行 Plan' : '到 Issue 页上执行'}。
      </p>
    );
  }
  if (!note) return null;
  return <p className="text-[0.8125rem] leading-relaxed font-semibold text-caution-ink">{note}</p>;
}
