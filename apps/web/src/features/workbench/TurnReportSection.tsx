import { cn } from 'cn';
import { ClipboardCheck, ChevronDown } from 'lucide-react';
import { useReportSubmissions } from '@/app/queries.ts';
import { ApiFault } from '@/components/panel.tsx';
import type { Issue, Session, TurnReport } from '@/lib/api/types.ts';
import { reportParts } from '@/lib/attention-report.ts';
import { formatFull, formatWhen } from '@/lib/format.ts';
import { issueSessions } from '@/lib/session-state.ts';
import { attemptOnBlock, turnReportLine } from '@/lib/turn-report.ts';
import { ReportAgain } from './SessionSummary.tsx';
import { RecordBlock, ReportArtifacts } from './PendingAction.tsx';

export function TurnReportSection({
  issue,
  session,
  report,
  attempt,
  latest,
  open,
  onToggle,
}: {
  issue: Issue;
  session: Session;
  report?: TurnReport;
  attempt?: ReturnType<typeof attemptOnBlock>;
  latest?: boolean;
  open?: boolean;
  onToggle?: (button: HTMLElement) => void;
}) {
  if (!report && !attempt) return null;
  const line = report && turnReportLine(report, session.id, issueSessions(issue));
  const summary = report && line && (
    <span className={cn('min-w-0 flex-1 leading-[1.7] wrap-anywhere', !open && 'line-clamp-3')}>
      <ClipboardCheck aria-hidden className="mr-1 inline size-3.5 align-[-2px] text-muted-foreground" />
      <strong className="mr-2">回报</strong>
      {line.facts.map((fact) => (
        <span
          key={fact.label}
          className={cn(
            'mr-1.5 whitespace-nowrap text-xs',
            fact.framed ? 'rounded-sm border border-input bg-card px-1 font-semibold' : 'text-muted-foreground',
          )}
        >
          {fact.label}
        </span>
      ))}
      <span className="whitespace-pre-line">{report.conclusion}</span>
    </span>
  );
  return (
    <section aria-label="回报" data-turn-report className="min-w-0 text-[0.8125rem]">
      {attempt === 'reporting' && (
        <p role="status" className="py-1 font-semibold">
          整理中
        </p>
      )}
      {attempt === 'failed' && (
        <div className="flex items-center justify-between gap-2">
          <p className="wrap-anywhere text-danger-ink">
            Reporter 没有回报{session.report?.error && '：' + session.report.error}
          </p>
          {latest && <ReportAgain session={session} />}
        </div>
      )}
      {summary &&
        (onToggle ? (
          <button
            type="button"
            aria-label={open ? '收起回报' : '展开回报'}
            aria-expanded={!!open}
            className="flex min-h-10 w-full items-start gap-1 rounded-sm py-1 text-left hover:bg-secondary sm:min-h-7"
            onClick={(e) => onToggle(e.currentTarget)}
          >
            {summary}
            <ChevronDown aria-hidden className={cn('mt-1 size-3.5 shrink-0', open && 'rotate-180')} />
          </button>
        ) : (
          <div>{summary}</div>
        ))}
      {open && report && (
        <div className="space-y-2 border-l-2 border-rule py-1 pl-3">
          {report.confirmItems.length > 0 && (
            <ul className="list-disc pl-4">
              {report.confirmItems.map((text, i) => (
                <li key={i}>{text}</li>
              ))}
            </ul>
          )}
          <ReportFiles issue={issue} report={report} />
          {line?.after && (
            <p>
              <span className="mr-2 text-muted-foreground">之后</span>
              {line.after}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <time dateTime={report.at} title={formatFull(report.at)} className="text-xs text-muted-foreground">
              交于 {formatWhen(report.at)}
            </time>
            {latest && attempt !== 'failed' && <ReportAgain session={session} />}
          </div>
        </div>
      )}
    </section>
  );
}

function ReportFiles({ issue, report }: { issue: Issue; report: TurnReport }) {
  const list = useReportSubmissions(
    issue.id,
    report.submissions.map((s) => s.id),
  );
  const { verification, review, artifacts } = reportParts(report, list.data);
  return (
    <>
      {list.error && <ApiFault error={list.error} title="读不到这次回报交的报告和文件" />}
      {verification && (
        <RecordBlock
          inTurn
          issueId={issue.id}
          kind="verification"
          report={verification.report}
          files={verification.files}
        />
      )}
      {review && <RecordBlock inTurn issueId={issue.id} kind="review" report={review.report} files={review.files} />}
      {artifacts.length > 0 && <ReportArtifacts issue={issue} turn={artifacts} list={list.data} />}
    </>
  );
}
