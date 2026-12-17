import { Link } from 'react-router';
import { paths } from '@/app/paths.ts';
import type { useDeckStats } from '@/app/queries.ts';
import { ReadNotice } from './ReadNotice.tsx';

export function Workload({ query }: { query: ReturnType<typeof useDeckStats> }) {
  const { data } = query;
  const totals = data?.totals;
  return (
    <>
      <ReadNotice query={query} name="工作量" />
      {data && totals && (
        <>
          <h2 className="dk-h">
            工作量<span className="dk-stat-scope">{data.scope?.name ?? '全部'}</span>
          </h2>
          <dl className="dk-nums">
            <div>
              <dt>open 的 Issue</dt>
              <dd>{totals.openIssueCount}</dd>
            </div>
            <div>
              <dt>其中准备做</dt>
              <dd>{totals.plannedCount}</dd>
            </div>
            <div>
              <dt>进行中的 Coordinator</dt>
              <dd>{totals.openCoordinatorCount}</dd>
            </div>
            <div>
              <dt>这周做完的 Issue</dt>
              <dd>{totals.doneThisWeekCount}</dd>
            </div>
          </dl>
          {data.scope === null && (
            <div className="dk-table">
              <div>
                <span>Project</span>
                <span>等你</span>
                <span>open</span>
                <span>进行中</span>
              </div>
              {data.rows.map((row) => (
                <Link key={row.projectId} to={paths.deck(row.projectId)} title={'选中 ' + row.projectName}>
                  <span>{row.projectName}</span>
                  <span className={row.waitingCount ? 'amber' : undefined}>{row.waitingCount || '–'}</span>
                  <span>{row.openIssueCount || '–'}</span>
                  <span>{row.openCoordinatorCount || '–'}</span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
