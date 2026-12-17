import { cn } from 'cn';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useInPlace, WIDE_PAGE } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { IssueItem, IssueItemVersion } from '@/lib/api/types.ts';
import { cannotSendBack, type Review, sendCheck, type ShownView, versionLabel } from '@/lib/plan-review.ts';
import { neighbours, newerPending } from '@/lib/plan-versions.ts';
import type { ReviewDraft, SaveState } from './use-review-draft.ts';
import { QueuedExecution } from '@/features/queue/QueueControls.tsx';

/**
 * The strip under the top bar. While the plan waits: how saving goes and the button that sends the
 * review; afterwards, what became of the plan. On a phone it also opens the list of annotations.
 * `heading` is a first line above the actions (the review page's number plate, title and state).
 */
export function ReviewToolbar({
  issueId,
  item,
  version,
  view,
  wide,
  draft,
  review,
  sending,
  blocked = false,
  onSend,
  onList,
  back,
  versionLink,
  onExecute,
  onDelete,
  pane = false,
  heading,
}: {
  issueId: string;
  item: IssueItem;
  version: IssueItemVersion;
  view: ShownView;
  wide: boolean;
  /** What is being written while the plan waits. */
  draft: ReviewDraft;
  /** What is shown once it no longer waits. */
  review: Review;
  sending: boolean;
  blocked?: boolean;
  onSend: () => void;
  /** Opens the list of annotations in the phone's sheet. */
  onList: () => void;
  back: string;
  /** The address of another version; the review page's own when not given. */
  versionLink?: (number: number) => string;
  /** Offers 执行 Plan beside sending while the version waits. */
  onExecute?: () => void;
  /** The button that deletes the whole plan, at the end of the strip. */
  onDelete?: ReactNode;
  /** Inside the Workbench's detail area: the strip spans the pane. */
  pane?: boolean;
  heading?: ReactNode;
}) {
  const newer = view.kind === 'pending' ? undefined : newerPending(item, version);
  const { next } = neighbours(item, version);
  // A phone's strip with 执行 Plan too: smaller buttons, no idle saving line, a second row when it still does not fit.
  const compact = !wide && onExecute !== undefined && view.kind === 'pending';
  return (
    <ActionStrip wide={wide} pane={pane} heading={heading} wrap={compact}>
      {view.kind === 'pending' ? (
        <>
          {!wide && <ListButton count={draft.review.annotations.length} onClick={onList} />}
          <SaveStatus save={draft.save} quiet={compact} />
          {onExecute && (
            <QueuedExecution issueId={issueId} version={version} compact={compact} disabled={sending} onExecute={onExecute} />
          )}
          <Button
            type="button"
            size={compact ? 'sm' : 'default'}
            disabled={!sendCheck(draft.review).ok || sending || blocked || cannotSendBack(version) !== undefined}
            title={cannotSendBack(version)}
            onClick={onSend}
          >
            {sending ? '发送中…' : sendCheck(draft.review).label}
          </Button>
          {onDelete}
        </>
      ) : (
        <>
          {!wide && (review.annotations.length > 0 || review.comment !== '') && (
            <ListButton count={review.annotations.length} onClick={onList} />
          )}
          <Afterwards
            view={view}
            back={back}
            next={next && versionLabel(next.version)}
            newer={newer && (versionLink ? versionLink(newer.version) : v1.planReview(issueId, item.id, newer.version))}
            newerLabel={newer && versionLabel(newer.version)}
            wide={wide}
            pane={pane}
          />
          {onDelete}
        </>
      )}
    </ActionStrip>
  );
}

/** 批注 N on a phone: opens the list. Which count it shows is up to the strip. */
function ListButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onClick}>
      批注 <span className="tabular">{count}</span>
    </Button>
  );
}

/** The strip of actions under the top bar, with its first line when it has one. */
function ActionStrip({
  wide,
  pane,
  heading,
  wrap = false,
  children,
}: {
  wide: boolean;
  pane: boolean;
  heading?: ReactNode;
  wrap?: boolean;
  children: ReactNode;
}) {
  const width = pane ? undefined : wide ? WIDE_PAGE : 'max-w-2xl';
  return (
    <div className="border-t border-panel-edge bg-desk">
      {heading && <div className={cn('mx-auto flex h-10 w-full items-end gap-2 px-4', width)}>{heading}</div>}
      <div className={cn('mx-auto flex min-h-13 w-full items-center gap-2 px-4 py-1.5', wrap && 'flex-wrap', width)}>
        {children}
      </div>
    </div>
  );
}

/** `quiet`: nothing while nothing is being saved (the page's hint says the review is kept). */
function SaveStatus({ save, quiet = false }: { save: SaveState; quiet?: boolean }) {
  const [text, tone] =
    save.kind === 'saving'
      ? ['保存中…', 'text-muted-foreground']
      : save.kind === 'saved'
        ? ['已保存', 'text-muted-foreground']
        : save.kind === 'failed'
          ? ['保存失败', 'font-bold text-danger-ink']
          : [quiet ? '' : '边写边保存', 'text-muted-foreground'];
  return (
    <span role="status" className={cn('min-w-0 flex-1 truncate text-[0.8125rem]', tone)}>
      {text}
    </span>
  );
}

/**
 * What became of the plan, and where to go from here. `next`: the version that came after this
 * one, if any; `newer`: the review page of the version that waits now.
 */
function Afterwards({
  view,
  back,
  next,
  newer,
  newerLabel,
  wide,
  pane,
}: {
  view: ShownView;
  back: string;
  next: string | undefined;
  newer: string | undefined;
  newerLabel: string | undefined;
  wide: boolean;
  pane: boolean;
}) {
  const inPlace = useInPlace();
  const text =
    view.kind === 'revised'
      ? next
        ? `已发送给 Agent，它改出了 ${next}`
        : '已发送给 Agent，它在改 plan'
      : view.kind === 'executed'
        ? pane ? '已执行，新会话见会话栏' : '已执行，新会话见 Issue 页'
        : view.kind === 'cancelled'
          ? '已作废：Agent 不再等这个 plan'
          : '这个 plan 已经不在等待';
  return (
    <>
      <p className="min-w-0 flex-1 text-[0.8125rem] leading-snug font-semibold">{text}</p>
      {newer ? (
        <Button asChild size="sm">
          <Link to={newer} {...inPlace}>
            {newerLabel} 已到，打开
          </Link>
        </Button>
      ) : (
        <Button asChild variant="secondary" size="sm">
          <Link to={back}>{pane ? '回到 Issue' : wide ? '回到 Issue 页' : '回 Issue 页'}</Link>
        </Button>
      )}
    </>
  );
}
