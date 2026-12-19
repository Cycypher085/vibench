import { NotGitNotice } from '@/features/issue/NotGitNotice.tsx';
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useDraggable, useDroppable, useSensor, useSensors, type KeyboardCoordinateGetter, type DragEndEvent } from '@dnd-kit/core';
import { cn } from 'cn';
import { GripVertical, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useClaudeBlocked } from '@/app/claude-guard.ts';
import { useCategories, useDevices, useIssues, useProject } from '@/app/queries.ts';
import { api, queryClient, sync } from '@/app/runtime.ts';
import { crumbLabel, PROJECTS_CRUMB } from '@/components/app-header.tsx';
import { NoticeLine, noticeOf, startNotice, type Notice } from '@/components/desk-notice.tsx';
import { IssueSummary } from '@/components/issue-summary.tsx';
import { ApiFault, Page, RowsSkeleton, TopBar } from '@/components/panel.tsx';
import { ProjectViewSwitch } from '@/components/project-view-switch.tsx';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { WorkflowMark } from '@/components/workflow-state.tsx';
import { Button } from '@/components/ui/button';
import { WorktreeBadge } from '@/features/worktree/WorktreeBadge.tsx';
import type { Category, Issue } from '@/lib/api/types.ts';
import { boardColumns, canDrag, dropAction, groupByColumn, placedIn } from '@/lib/board.ts';
import { refreshRejectedProject, refreshIssueViews } from '@/lib/issue-edit.ts';
import { countLine } from '@/lib/issue-list.ts';
import { slotClass, workflowPaint } from '@/lib/signal-scheme.ts';

export function BoardPage() {
  const { projectId = '' } = useParams();
  const project = useProject(projectId);
  const issues = useIssues(projectId);
  const categories = useCategories(projectId);
  const error = project.error ?? issues.error ?? categories.error;
  const desktop = useMediaQuery(SESSION_BESIDE);
  // The toolbar is the list page's, in the same place: the board shows every issue, so the count is the total.
  const total = issues.data && (
    <span className="min-w-0 text-[0.8125rem] text-muted-foreground tabular">
      {countLine(issues.data.length, issues.data.length, { short: !desktop })}
    </span>
  );
  return (
    <>
      <TopBar crumbs={[PROJECTS_CRUMB, { label: crumbLabel(project.data?.name, project.error, '项目'), project: projectId }]} phoneTitle wide />
      <Page wide className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ProjectViewSwitch projectId={projectId} view="board" categories={categories.data ?? []} summary={total} />
          <Button asChild><Link to={v1.newIssue(projectId)}><Plus />新建 Issue</Link></Button>
        </div>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{project.data?.git === false ? '草稿可在 Backlog 和 To Do 之间拖动。' : '草稿可拖动；拖入 In Progress 启动。'}手机长按拖动，左右滑动看列。</p>
      </Page>
      {error ? <Page><ApiFault title="读不到看板" error={error} /></Page> : !issues.data || !categories.data || !project.data ? <Page><div aria-label="看板加载中"><RowsSkeleton /></div></Page> : <Board issues={issues.data} categories={categories.data} git={project.data.git} masterId={project.data.deviceId} />}
    </>
  );
}

type Pending = { categoryId: string; text: string };

function Board({ issues, categories, masterId, git }: { git: boolean; issues: Issue[]; categories: Category[]; masterId: string }) {
  const { projectId = '' } = useParams();
  const [refused, setRefused] = useState<string>();
  const claudeBlocked = useClaudeBlocked(projectId);
  const devices = useDevices().data;
  const columns = boardColumns(categories);
  const [active, setActive] = useState<Issue | undefined>();
  const [pending, setPending] = useState<Record<string, Pending>>({});
  const [settled, setSettled] = useState<Record<string, Issue>>({});
  const pendingIds = useRef(new Set<string>());
  const [notice, setNotice] = useState<Notice | undefined>();
  // Query notifications can follow the local pending update by one render. Keep the response
  // visible until the cache catches up so a successful card does not flash back to its old column.
  const grouped = groupByColumn(issues.map(issue => {
    const response = settled[issue.id];
    const current = response && response.revision > issue.revision ? response : issue;
    if (!canDrag(current) && pending[issue.id]) return current;
    if (pending[issue.id]) return placedIn(current, pending[issue.id]!.categoryId);
    return current;
  }), columns);
  const coordinates: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
    const direction = event.code === 'ArrowRight' || event.code === 'ArrowDown' ? 1 : event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    const currentId = context.over?.id ?? active?.board.categoryId;
    const index = columns.findIndex(c => c.id === currentId);
    const next = columns[index + direction];
    const rect = next && context.droppableRects.get(next.id);
    const collision = context.collisionRect;
    if (!rect || !collision) return;
    return { x: currentCoordinates.x + rect.left + rect.width / 2 - collision.left - collision.width / 2,
      y: currentCoordinates.y + rect.top + rect.height / 2 - collision.top - collision.height / 2 };
  };
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: coordinates, scrollBehavior: 'auto' }),
  );

  async function dropped({ active: dragged, over }: DragEndEvent) {
    setActive(undefined);
    const issue = issues.find(i => i.id === dragged.id);
    const target = columns.find(c => c.id === over?.id);
    const action = issue && target && dropAction(issue, target);
    if (action) await place(issue, target, action);
  }

  async function place(issue: Issue, target: Category, action: 'move' | 'start') {
    if (pendingIds.current.has(issue.id) || dropAction(sync.freshIssue(issue), target) !== action) return;
    setRefused(undefined);
    if (action === 'start' && !git) {
      setRefused(issue.id);
      setNotice(undefined);
      return;
    }
    if (action === 'start' && issue.run.agent === 'claude' && claudeBlocked) {
      setNotice({ tone: 'caution', title: 'Claude 已暂停，等待保护解除后手动恢复' });
      return;
    }
    const device = devices?.find(d => d.id === masterId)?.name;
    pendingIds.current.add(issue.id);
    setNotice(undefined);
    setPending(previous => ({ ...previous, [issue.id]: { categoryId: target.id, text: action === 'start' ? '启动中…' : '移动中…' } }));
    try {
      const result = await api.moveIssue(issue.id, target.id);
      sync.storeIssue(result.issue);
      setSettled(previous => ({ ...previous, [issue.id]: result.issue }));
      if (refreshRejectedProject(queryClient, projectId, result.startError)) setRefused(issue.id);
      setNotice(startNotice(result, action === 'start' ? '启动' : '移动', device));
    } catch (error) {
      if (refreshRejectedProject(queryClient, projectId, error)) setRefused(issue.id);
      void refreshIssueViews(queryClient, issue);
      setNotice(noticeOf(action === 'start' ? '启动失败' : '移动失败', error, device));
    } finally {
      pendingIds.current.delete(issue.id);
      setPending(previous => { const next = { ...previous }; delete next[issue.id]; return next; });
    }
  }

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={event => setActive(issues.find(i => i.id === event.active.id))}
        onDragCancel={() => setActive(undefined)} onDragEnd={dropped}
        accessibility={{ screenReaderInstructions: { draggable: '按空格开始拖动，用方向键切换列，空格放下，Escape 取消。' } }}>
        {/* Five columns (To Merge after In Review): from 1024px they share the width, at least 240px each, so all five fit from 1280px; narrower, it scrolls. */}
        <div aria-label="项目看板" className={cn('mx-auto flex max-w-[1680px] gap-3 overflow-x-auto px-4 pb-6', !active && 'snap-x snap-mandatory')}>
          {columns.map(category => <Column refused={refused} key={category.id} category={category} issues={grouped.get(category.id) ?? []} active={active} pending={pending} />)}
        </div>
        <DragOverlay dropAnimation={null}>{active && <div className="w-72 rounded-lg border border-input bg-card p-3"><div className="flex flex-wrap items-center gap-2"><IssueSummary issue={active} mark={<WorktreeBadge issue={active} inert className="ml-0.5" />} /></div></div>}</DragOverlay>
      </DndContext>
      {notice && <div className="sticky bottom-0 mx-auto max-w-2xl bg-desk p-3"><NoticeLine notice={notice} onDismiss={() => { setNotice(undefined); }} /></div>}
    </>
  );
}

function Column({ category, issues, active, pending, refused }: { refused?: string; category: Category; issues: Issue[]; active?: Issue; pending: Record<string, Pending> }) {
  const { setNodeRef, isOver } = useDroppable({ id: category.id });
  const allowed = active && dropAction(active, category) !== null;
  return (
    <section ref={setNodeRef} aria-label={category.name} data-column-type={category.type} className={cn(slotClass(workflowPaint(category.type)), 'min-h-72 w-[80vw] shrink-0 snap-start scroll-mx-4 rounded-lg bg-desk p-3 sm:w-80 lg:w-0 lg:min-w-60 lg:grow',
      active && !allowed && active.board.categoryId !== category.id && 'opacity-45', allowed && 'ring-1 ring-hand', allowed && isOver && 'ring-2')}>
      {/* The column's colour, by its type: a band along its top, and its square before the name the user gave it. */}
      <div aria-hidden data-column-band className="-mx-3 -mt-3 mb-3 h-[3px] rounded-t-lg bg-s-lamp" />
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold"><WorkflowMark type={category.type} /><span className="min-w-0 flex-1 truncate">{category.name}</span><span aria-label={`${issues.length} 个 Issue`} className="font-mono text-xs text-muted-foreground">{issues.length}</span></h2>
      {issues.length === 0 ? <p className="rounded-md border border-dashed border-input p-4 text-[0.8125rem] text-muted-foreground">暂无 Issue</p> : <ul className="space-y-3">{issues.map(issue => <BoardCard refused={refused === issue.id} key={issue.id} issue={issue} pending={pending[issue.id]?.text} />)}</ul>}
    </section>
  );
}

function BoardCard({ issue, pending, refused }: { refused: boolean; issue: Issue; pending?: string }) {
  const draggable = canDrag(issue) && !pending;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: issue.id, disabled: !draggable });
  const { onKeyDown: _key, ...pointerListeners } = listeners ?? {};
  return (
    <li ref={setNodeRef} {...(draggable ? pointerListeners : {})} aria-busy={!!pending}
      className={cn('relative rounded-md border border-panel-edge bg-card transition-colors hover:bg-secondary', isDragging && 'opacity-35')}>
      {/* The title's link is stretched over the card; the worktree tag and the handle stand above it. */}
      <div className={cn('flex flex-wrap items-center gap-2 p-3', draggable && 'pr-10')}>
        <IssueSummary issue={issue} href={v1.issue(issue.id)} onLinkClick={event => { if (isDragging) event.preventDefault(); }}
          pending={pending} mark={<WorktreeBadge issue={issue} className="ml-0.5" />} />
      </div>
      {draggable && <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`拖动 #${issue.number} ${issue.title}`}
        className="absolute top-1 right-1 z-10 grid size-9 cursor-grab place-items-center rounded-md text-muted-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"><GripVertical className="size-4" /></button>}
      {refused && <div className="relative z-10" onPointerDown={event => event.stopPropagation()}>
        <NotGitNotice projectId={issue.projectId} />
      </div>}
    </li>
  );
}
