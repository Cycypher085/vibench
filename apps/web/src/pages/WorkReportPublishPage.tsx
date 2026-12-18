import type { CoordinatorWorkReportResponse } from '@vibench/http';
import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router';
import { paths } from '@/app/paths.ts';
import { useRewriteWorkReport, useSaveWorkReportLabels, useWorkReport } from '@/app/queries.ts';
import { ApiError } from '@/lib/api/client.ts';
import { checkReportLabels } from '@/lib/work-report/check.ts';
import { Publish } from '@/features/work-report/publish/Publish.tsx';
import { NO_WORK, NO_WORK_HINT } from '@/features/work-report/text.ts';
import '@/features/work-report/work-report.css';
import { ReadError, ReportBar, useReportCommits } from './WorkReportParts.tsx';

/**
 * 准备公开 (kb/plans/2026-12-17-work-report「7. 准备公开」). Coming in asks the Server to rewrite the titles
 * that have none yet; the rewrite runs there, so the page can be left and come back to. While it runs the
 * report is read again every 2 s (useWorkReport). A run that failed or stopped halfway waits for 再试一次.
 */
export function WorkReportPublishPage() {
  const { coordinatorId = '' } = useParams();
  const query = useWorkReport(coordinatorId);
  const { commits } = useReportCommits(coordinatorId);
  const rewrite = useRewriteWorkReport(coordinatorId);
  const save = useSaveWorkReportLabels(coordinatorId);
  const data = query.data;

  const asked = useRef(false);
  const { mutate: startRewrite } = rewrite;
  useEffect(() => {
    if (!data || !query.isFetchedAfterMount || asked.current) return;
    asked.current = true;
    if (shouldRewrite(data)) startRewrite();
  }, [data, query.isFetchedAfterMount, startRewrite]);

  const problem = save.error
    ? `没有存上：${message(save.error)}`
    : rewrite.error && !(rewrite.error instanceof ApiError && rewrite.error.status === 409)
      ? `没能开始改写：${message(rewrite.error)}`
      : null;

  return (
    <div className="wrp">
      <ReportBar coordinatorId={coordinatorId} title={data?.report.title} publish />
      <main className="wrp-body">
        {query.error && !data ? (
          <ReadError error={query.error} busy={query.isFetching} onRetry={() => void query.refetch()} />
        ) : !data ? (
          <p className="wrp-empty" role="status">
            正在读取工作报告…
          </p>
        ) : data.report.workers.length === 0 ? (
          <div className="wrp-empty">
            <b>{NO_WORK}</b>
            <p>{NO_WORK_HINT}</p>
          </div>
        ) : (
          <Publish
            data={data}
            commits={commits}
            starting={rewrite.isPending}
            onSave={(labels) => save.mutate({ labels })}
            onRewrite={() => rewrite.mutate()}
            problem={problem}
            back={
              <Link className="btn" to={paths.coordinatorReport(coordinatorId)}>
                回到报告
              </Link>
            }
          />
        )}
      </main>
    </div>
  );
}

/** Some title has no label yet and no run is waiting on the user (a failed or partial one waits for 再试一次). */
function shouldRewrite(data: CoordinatorWorkReportResponse) {
  if (data.rewrite) return false;
  return checkReportLabels(data).rows.some((row) => !row.label);
}

function message(error: Error) {
  if (error instanceof ApiError && error.status === 0) return '连不上 Vibench';
  return error.message || '出了错';
}
