import { toRecord } from '../workbench/PendingAction.tsx';
import { cn } from 'cn';
import { FileSearch } from 'lucide-react';
import { useSubmission } from '@/app/queries.ts';
import { ApiFault } from '@/components/panel.tsx';
import type { Session } from '@/lib/api/types.ts';
import { formatFull, formatWhen } from '@/lib/format.ts';
import { Conclusion, Report } from './SubmissionSection.tsx';
import { FileGrid } from '@/features/files/FileViewer.tsx';

// What a Code Review session submitted (follow-up PRD「Code Review 会话」「显示」): its report, once.
// A report carries no verdict, so none of it is coloured: a neutral tag on its row, the report's
// first paragraph and the files on its card, the whole report and every file at the top of the
// session pane. A Code Review session that has not submitted says so; other sessions have none.

/** A report submitted, as a small neutral tag beside the session it is of: no colour, no band. */
export function ReviewTag({ className }: { className?: string }) {
  return (
    <span
      data-review-tag
      aria-label="已交 Code Review 报告"
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-sm border border-input bg-card px-2 text-xs leading-none font-bold whitespace-nowrap',
        className,
      )}
    >
      <FileSearch aria-hidden className="size-3.5 text-muted-foreground" />
      已交报告
    </span>
  );
}

/** Which Code Review of the issue it was, and when it was submitted. */
function ReviewLine({ review, className }: { review: NonNullable<Session['review']>; className?: string }) {
  return (
    <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] leading-snug', className)}>
      <ReviewTag />
      <span className="font-bold">第 {review.number} 次 Code Review</span>
      <span className="text-muted-foreground">
        交于{' '}
        <time
          dateTime={review.submittedAt}
          title={formatFull(review.submittedAt)}
          className="font-mono text-xs tabular"
        >
          {formatWhen(review.submittedAt)}
        </time>
      </span>
    </p>
  );
}

/**
 * At the top of the session pane under its summary, a Code Review session's report (region
 * 「Code Review 报告」): which one it was and when, the whole report and every file. Before it
 * submitted, one line says it has not. Other sessions have nothing here.
 */
export function SessionReview({ session }: { session: Session }) {
  if (session.source !== 'review') return null;
  return (
    <section aria-label="Code Review 报告" className="py-1">
      {session.review ? (
        <SubmittedReview session={session} review={session.review} />
      ) : (
        <p className="flex min-h-8 items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <FileSearch aria-hidden className="size-3.5" />
          还没有交上 Code Review 报告
        </p>
      )}
    </section>
  );
}

function SubmittedReview({ session, review }: { session: Session; review: NonNullable<Session['review']> }) {
  const { submission, list } = useSubmission(session.issueId, 'review', session.id, review.number);
  return (
    <div className="rounded-lg border border-panel-edge bg-card">
      <ReviewLine review={review} className="border-b border-rule px-3 py-2" />
      <div className="space-y-3 px-3 pt-2 pb-3">
        {list.error ? (
          <ApiFault error={list.error} title="读不到这次 Code Review 交上的报告和文件" />
        ) : !submission ? (
          <div aria-label="读取中" className="h-16 animate-pulse rounded-md bg-muted" />
        ) : (
          <>
            <Conclusion conclusion={submission.conclusion} />
            <Report issueId={session.issueId} report={submission.report} fold="short" what="Code Review" />
            {submission.files.length > 0 && (
              <FileGrid issueId={session.issueId} files={submission.files} compact label="证据" />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A Code Review session's report on its card in the session list, a part of the card behind a
 * Register Rule: which one it was and when, the report's first paragraph and the files, images as
 * thumbnails. Before it submitted, one line says so.
 */
export function CardReview({ session, turn }: { turn?: number; session: Session }) {
  const review = session.review;
  return (
    <div
      data-review={review ? 'submitted' : 'none'}
      className="mt-1 flex flex-wrap items-center gap-x-2 border-t border-rule pt-1"
    >
      {review ? (
        <>
          <ReviewLine review={review} />
          {turn !== undefined && <span className="text-xs">回合 {turn} 交的</span>}
          <button
            type="button"
            className="min-h-10 text-xs font-semibold underline sm:min-h-6"
            onClick={(e) => toRecord(e, 'review')}
          >
            看Code Review记录
          </button>
        </>
      ) : (
        <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <FileSearch aria-hidden className="size-3.5" />
          还没有交上 Code Review 报告
        </p>
      )}
    </div>
  );
}
