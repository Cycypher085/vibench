import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { paths } from '@/app/paths.ts';
import { useWorkReport } from '@/app/queries.ts';
import { NO_WORK, NO_WORK_HINT } from '@/features/work-report/text.ts';
import { WorkReport, type ReportLinks } from '@/features/work-report/WorkReport.tsx';
import '@/features/work-report/work-report.css';
import { ReadError, ReportBar, useReportCommits } from './WorkReportParts.tsx';

/**
 * A Coordinator's work report (kb/plans/2026-12-17-work-report): the chart, and the replay behind it.
 * Reading it writes nothing to the Coordinator; the commits come on their own and may not come at all.
 */
export function WorkReportPage() {
  const { coordinatorId = '' } = useParams();
  const query = useWorkReport(coordinatorId);
  const { commits, retry } = useReportCommits(coordinatorId);
  const report = query.data?.report;

  const links = useMemo<ReportLinks>(
    () => ({
      task: (n) => paths.coordinator(coordinatorId, { target: { kind: 'task', n } }),
      question: (n) => paths.coordinator(coordinatorId, { target: { kind: 'question', n } }),
    }),
    [coordinatorId],
  );

  return (
    <div className="wrp">
      <ReportBar coordinatorId={coordinatorId} title={report?.title} />
      <main className="wrp-body">
        {query.error ? (
          <ReadError error={query.error} busy={query.isFetching} onRetry={() => void query.refetch()} />
        ) : !report ? (
          <p className="wrp-empty" role="status">
            正在读取工作报告…
          </p>
        ) : report.workers.length === 0 ? (
          <div className="wrp-empty">
            <b>{NO_WORK}</b>
            <p>{NO_WORK_HINT}</p>
          </div>
        ) : (
          <WorkReport
            report={report}
            commits={commits}
            pub={false}
            links={links}
            onRetryCommits={retry}
            actions={
              <Link className="btn" to={paths.coordinatorReportPublish(coordinatorId)}>
                准备公开
              </Link>
            }
          />
        )}
      </main>
    </div>
  );
}
