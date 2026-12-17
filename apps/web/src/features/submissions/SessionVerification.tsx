import { toRecord } from '../workbench/PendingAction.tsx';
import { cn } from 'cn';
import { ClipboardCheck } from 'lucide-react';
import { useSubmission } from '@/app/queries.ts';
import { ApiFault } from '@/components/panel.tsx';
import { pastNeedsUser } from '@/lib/submissions.ts';
import type { Issue, Session, SessionVerification as Verification } from '@/lib/api/types.ts';
import { formatFull, formatWhen } from '@/lib/format.ts';
import { Conclusion, Report } from './SubmissionSection.tsx';
import { FileGrid } from '@/features/files/FileViewer.tsx';
import { VerdictTag } from './verdict.tsx';

/**
 * What a session submitted last (M3「验收记录」, self-verification plan「在网页上查看」), at the top of the
 * session pane under its summary: the verdict, which verification it was and when, the whole report and
 * every file. A verification session's is 验证结论, and before it submitted one line says it has not; a
 * session that checked its own work (the last of the follow-ups that are on: the working session,
 * or the Code Review session when verification is off), 自我验证, only once it submitted. Other
 * sessions have nothing here. A 待你确认 the issue no longer waits for is grey (pastNeedsUser).
 */
export function SessionVerification({ issue, session }: { issue: Issue; session: Session }) {
  const own = session.source !== 'verification';
  if (own && !session.verification) return null;
  return (
    <section aria-label={own ? '自我验证' : '验证结论'} className="py-1">
      {session.verification ? (
        <Submitted session={session} verification={session.verification} past={pastNeedsUser(issue, session.verification)} />
      ) : (
        <p className="flex min-h-8 items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <ClipboardCheck aria-hidden className="size-3.5" />
          还没有交上验证结论
        </p>
      )}
    </section>
  );
}

function Submitted({ session, verification, past }: { session: Session; verification: Verification; past: boolean }) {
  const { submission, list } = useSubmission(session.issueId, 'verification', session.id, verification.number);
  return (
    <div className="rounded-lg border border-panel-edge bg-card">
      <VerdictLine verification={verification} past={past} className="border-b border-rule px-3 py-2" />
      <div className="space-y-3 px-3 pt-2 pb-3">
        {list.error ? (
          <ApiFault error={list.error} title="读不到这次验证交上的报告和证据" />
        ) : !submission ? (
          <div aria-label="读取中" className="h-16 animate-pulse rounded-md bg-muted" />
        ) : (
          <>
            <Conclusion conclusion={submission.conclusion} confirmItems={submission.confirmItems} />
            {submission.report && <Report issueId={session.issueId} report={submission.report} fold="short" />}
            {submission.files.length > 0 && (
              <FileGrid issueId={session.issueId} files={submission.files} compact label="证据" />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The verdict, which verification of the issue it was, and when it was submitted. */
function VerdictLine({ verification, past, className }: { verification: Verification; past: boolean; className?: string }) {
  return (
    <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] leading-snug', className)}>
      <VerdictTag verdict={verification.verdict} past={past} />
      <span className="font-bold">第 {verification.number} 次验证</span>
      <span className="text-muted-foreground">
        交于{' '}
        <time
          dateTime={verification.submittedAt}
          title={formatFull(verification.submittedAt)}
          className="font-mono text-xs tabular"
        >
          {formatWhen(verification.submittedAt)}
        </time>
      </span>
    </p>
  );
}

/**
 * The verdict a session submitted, on its card in the session list, a part of the card behind a
 * Register Rule: the verdict, which verification it was and when, the report's first paragraph, and the
 * files, images as thumbnails, the others by icon and name. A verification session's before it
 * submitted: one line says so. The card shows it for a verification session, and for any other once it
 * submitted (self-verification). A 待你确认 the issue no longer waits for is grey (pastNeedsUser).
 */
export function CardVerdict({ issue, session, turn }: { turn?: number; issue: Issue; session: Session }) {
  const verification = session.verification;
  return (
    <div
      data-verification-verdict={verification?.verdict ?? 'none'}
      className="mt-1 flex flex-wrap items-center gap-x-2 border-t border-rule pt-1"
    >
      {verification ? (
        <>
          <VerdictLine verification={verification} past={pastNeedsUser(issue, verification)} />
          {turn !== undefined && <span className="text-xs">回合 {turn} 交的</span>}
          <button
            type="button"
            className="min-h-10 text-xs font-semibold underline sm:min-h-6"
            onClick={(e) => toRecord(e, 'verification')}
          >
            看验证记录
          </button>
        </>
      ) : (
        <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <ClipboardCheck aria-hidden className="size-3.5" />
          还没有交上验证结论
        </p>
      )}
    </div>
  );
}
