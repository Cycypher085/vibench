import { ChevronRight, Plus } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useCategories, useIssues, useProject } from '@/app/queries.ts';
import { crumbLabel, PROJECTS_CRUMB } from '@/components/app-header.tsx';
import { IssueSummary } from '@/components/issue-summary.tsx';
import { ApiFault, Page, RowsSkeleton, TopBar } from '@/components/panel.tsx';
import { ProjectViewSwitch } from '@/components/project-view-switch.tsx';
import { Button } from '@/components/ui/button';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { FilterSheet } from '@/features/issue-list/FilterSheet.tsx';
import { IssueSearch } from '@/features/issue-list/IssueSearch.tsx';
import { IssueTable } from '@/features/issue-list/IssueTable.tsx';
import { SortSwitch } from '@/features/issue-list/SortSwitch.tsx';
import { StateFilter } from '@/features/issue-list/StateFilter.tsx';
import { WorktreeBadge } from '@/features/worktree/WorktreeBadge.tsx';
import type { Category, Issue } from '@/lib/api/types.ts';
import {
  ALL,
  countLine,
  countStates,
  emptyLine,
  groupCount,
  listIssues,
  readListParams,
  stateNames,
  writeListParams,
  type ListParams,
} from '@/lib/issue-list.ts';

/**
 * A project's issues as a list (kb/docs/web/home-and-projects.md「项目内的 Issue 列表」). From 1024px
 * the table is beside a column of search, workflow state and sort; narrower it is one column with
 * the search, a 筛选 button that opens a sheet, and the rows. What is shown (state, search, sort)
 * lives in the address, so a reload, a link and the back button all keep it.
 */
export function ProjectPage() {
  const { projectId = '' } = useParams();
  const [search, setSearch] = useSearchParams();
  const desktop = useMediaQuery(SESSION_BESIDE);
  const params = readListParams(search);
  const project = useProject(projectId);
  const issues = useIssues(projectId);
  const categories = useCategories(projectId);
  const loaded = issues.data && categories.data ? { issues: issues.data, categories: categories.data } : undefined;
  const counts = loaded && countStates(loaded.issues, loaded.categories, params.query);
  const shown = loaded && listIssues(loaded.issues, loaded.categories, params);
  const names = stateNames(categories.data);
  // The address is the only place the choices live; changing it neither scrolls the page nor adds a history entry.
  const change = (patch: Partial<ListParams>) =>
    setSearch(writeListParams(search, { ...params, ...patch }), { replace: true, preventScrollReset: true });
  const summary = loaded && (
    <span className="min-w-0 text-[0.8125rem] text-muted-foreground tabular">
      {countLine(shown!.length, loaded.issues.length, { short: !desktop })}
    </span>
  );
  const body = (
    <ListBody
      desktop={desktop}
      loaded={loaded}
      shown={shown}
      counts={counts}
      params={params}
      error={issues.error ?? categories.error}
      onChange={change}
    />
  );
  const newIssue = (
    <Button asChild={true} size={desktop ? 'default' : 'lg'} className={desktop ? undefined : 'w-full'}>
      <Link to={v1.newIssue(projectId)}>
        <Plus />
        新建 Issue
      </Link>
    </Button>
  );

  return (
    <>
      <TopBar
        crumbs={[PROJECTS_CRUMB, { label: crumbLabel(project.data?.name, project.error, '项目'), project: projectId }]}
        phoneTitle
        wide
      />
      <Page wide className="space-y-4">
        {project.error && <ApiFault error={project.error} title="读不到这个项目" />}
        {desktop ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <ProjectViewSwitch
                projectId={projectId}
                view="list"
                categories={categories.data ?? []}
                summary={summary}
              />
              {newIssue}
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_22.5rem] items-start gap-5">
              <section aria-label="Issue 列表">{body}</section>
              <aside aria-label="搜索与筛选" className="space-y-4">
                <IssueSearch value={params.query} onChange={(query) => change({ query })} />
                <div>
                  <h2 className="mb-2 text-sm font-bold text-muted-foreground">工作流状态</h2>
                  <StateFilter
                    selection={params.selection}
                    counts={counts}
                    names={names}
                    onChange={(selection) => change({ selection })}
                    variant="side"
                  />
                </div>
                <div>
                  <h2 className="mb-2 text-sm font-bold text-muted-foreground">排序</h2>
                  <SortSwitch value={params.sort} onChange={(sort) => change({ sort })} />
                </div>
              </aside>
            </div>
          </>
        ) : (
          <>
            <ProjectViewSwitch projectId={projectId} view="list" categories={categories.data ?? []} summary={summary} />
            {newIssue}
            <div className="flex items-center gap-2">
              <IssueSearch className="min-w-0 flex-1" value={params.query} onChange={(query) => change({ query })} />
              {loaded && (
                <FilterSheet
                  issues={loaded.issues}
                  categories={loaded.categories}
                  counts={counts}
                  names={names}
                  selection={params.selection}
                  query={params.query}
                  sort={params.sort}
                  onApply={({ selection, sort }) => change({ selection, sort })}
                />
              )}
            </div>
            <section aria-label="Issue 列表">{body}</section>
          </>
        )}
      </Page>
    </>
  );
}

function ListBody({
  desktop,
  loaded,
  shown,
  counts,
  params,
  error,
  onChange,
}: {
  desktop: boolean;
  loaded: { issues: Issue[]; categories: Category[] } | undefined;
  shown: Issue[] | undefined;
  counts: ReturnType<typeof countStates> | undefined;
  params: ListParams;
  error: unknown;
  onChange: (patch: Partial<ListParams>) => void;
}) {
  if (error) return <ApiFault error={error} title="读不到 Issue 列表" />;
  if (!loaded || !shown || !counts) return <RowsSkeleton />;
  if (shown.length > 0)
    return desktop ? (
      <IssueTable issues={shown} />
    ) : (
      <ul className="overflow-hidden rounded-lg border border-panel-edge bg-card">
        {shown.map((issue) => (
          <IssueRow key={issue.id} issue={issue} />
        ))}
      </ul>
    );
  const hiddenMatches = groupCount(counts, new Set([...ALL].filter((type) => !params.selection.has(type))));
  const empty = emptyLine({ ...params, hiddenMatches, categories: loaded.categories });
  return (
    <div className="rounded-lg border border-dashed border-input p-4">
      <p className="text-sm leading-relaxed text-muted-foreground">{empty.text}</p>
      {empty.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {empty.actions.includes('all') && (
            <Button variant="outline" size="sm" onClick={() => onChange({ selection: ALL })}>
              看全部
            </Button>
          )}
          {empty.actions.includes('clear-search') && (
            <Button variant="outline" size="sm" onClick={() => onChange({ query: '' })}>
              清空搜索
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** A row of the phone's list: the title's link is stretched over it, the worktree tag stands above. */
function IssueRow({ issue }: { issue: Issue }) {
  return (
    <li className="relative flex items-center gap-3 border-b border-rule px-3 py-3 transition-colors last:border-b-0 hover:bg-secondary has-[a:active]:bg-accent">
      <IssueSummary
        issue={issue}
        workflow
        href={v1.issue(issue.id)}
        mark={<WorktreeBadge issue={issue} className="ml-0.5" />}
        queue
      />
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </li>
  );
}
