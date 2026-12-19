import { House } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { middleLink } from '@/features/coordinator/window.ts';
import { Link } from 'react-router';
import { paths } from '@/app/paths.ts';
import { useWorkReportCommits } from '@/app/queries.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { CommitsView } from '@/features/work-report/model.ts';

// What the two work report pages (the report, 准备公开) share.

/** The bar above both report pages: home, the Coordinator, the report, and the publish step when on it. */
export function ReportBar({ coordinatorId, title, publish }: { coordinatorId: string; title?: string; publish?: boolean }) {
  return (
    <nav className="wrp-bar" aria-label="位置">
      <Link to={paths.home()} aria-label="回到首页" title="回到首页">
        <House size={18} />
      </Link>
      <span aria-hidden>›</span>
      <Link className="title" to={paths.coordinator(coordinatorId)} onAuxClick={middleLink}>
        {title || 'Coordinator'}
      </Link>
      <span aria-hidden>›</span>
      {publish ? (
        <>
          <Link to={paths.coordinatorReport(coordinatorId)}>工作报告</Link>
          <span aria-hidden>›</span>
          <span aria-current="page">准备公开</span>
        </>
      ) : (
        <span aria-current="page">工作报告</span>
      )}
    </nav>
  );
}

export function ReadError({ error, busy, onRetry }: { error: Error; busy: boolean; onRetry: () => void }) {
  return (
    <div className="wrp-empty" role="status">
      <b>{error instanceof ApiError && error.status === 404 ? '找不到这个 Coordinator' : '读不到工作报告'}</b>
      <button type="button" className="btn" disabled={busy} onClick={onRetry}>
        再读一次
      </button>
    </div>
  );
}

/** The commits as the report draws them: being read, read, or why not. */
export function useReportCommits(coordinatorId: string) {
  const read = useWorkReportCommits(coordinatorId);
  const commits = useMemo<CommitsView>(() => {
    if (read.isFetching) return { state: 'loading' };
    if (read.data) return read.data;
    if (read.error) return { state: 'unavailable', reason: commitError(read.error) };
    return { state: 'loading' };
  }, [read.isFetching, read.data, read.error]);
  const { refetch } = read;
  return { commits, retry: useCallback(() => void refetch(), [refetch]) };
}

function commitError(error: Error) {
  if (error instanceof ApiError && error.status === 0) return '连不上 Vibench';
  return error.message || '读的时候出了错';
}
