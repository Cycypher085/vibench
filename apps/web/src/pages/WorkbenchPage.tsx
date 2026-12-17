import { MonitorSmartphone } from 'lucide-react';
import { useRef, useState } from 'react';
import type { PanelImperativeHandle } from 'react-resizable-panels';
import { Link, useParams, useSearchParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useIssue, useWorkbench } from '@/app/queries.ts';
import { ApiFault, RowsSkeleton } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { IssueColumn } from '@/features/workbench/IssueColumn.tsx';
import { folding, IssueBesideSession, OpeningPanel, unfoldSession } from '@/features/workbench/panes.tsx';
import { SessionPane } from '@/features/workbench/SessionPane.tsx';
import { SideSheet } from '@/features/workbench/SideSheet.tsx';
import { useAttentionAlerts } from '@/features/workbench/use-attention-alerts.ts';
import { Sidebar, SidebarStrip } from '@/features/workbench/Sidebar.tsx';
import { useNow } from '@/features/workbench/use-now.ts';
import { useWorkbenchLayout } from '@/features/workbench/use-workbench-layout.ts';
import { type OpenedTurns, useIssueFrame, useOpenedTurns } from '@/features/workbench/use-issue-frame.ts';
import { tabParam, WorkbenchContext } from '@/features/workbench/workbench-context.ts';
import { WorkbenchPlanReview } from '@/features/workbench/WorkbenchPlanReview.tsx';
import type { WorkbenchTab } from '@/lib/workbench.ts';
import type { WorkbenchLayout } from '@/lib/workbench-layout.ts';

/** Below this the Workbench is not offered: the phone has its own pages. */
const DESKTOP = '(min-width: 768px)';
/** From here the sidebar stands open beside the rest; below it is a strip. */
const SIDEBAR_BESIDE = '(min-width: 1280px)';

/** The folded sidebar: a strip this wide. */
const SIDEBAR_STRIP = 56;

/**
 * The desktop Workbench (`/workbench`): the sidebar of issues, grouped into four tabs, and the
 * selected issue on the right, its column and its session side by side; or one version of its plan,
 * filling the right. Panes can be dragged wider and folded, which this browser remembers; a narrower
 * window folds the sidebar to a strip, then turns the session pane into a drawer. On a phone it
 * only says so, with the way home.
 */
export function WorkbenchPage() {
  const desktop = useMediaQuery(DESKTOP);
  if (!desktop) return <PhoneHint />;
  return <Workbench />;
}

function PhoneHint() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 px-4 py-10">
      <MonitorSmartphone aria-hidden className="size-8 text-muted-foreground" />
      <h1 className="text-[1.0625rem] font-bold tracking-[0.01em]">Workbench 是桌面界面</h1>
      <p className="text-[0.9375rem] leading-relaxed">
        它把 Issue 列表、Issue 和会话并排放开，需要至少 768 像素宽的窗口。手机上请用手机界面：回答提问、审阅
        plan、发消息，那里都能做。
      </p>
      <Button asChild size="lg">
        <Link to={v1.home()}>回到首页</Link>
      </Button>
    </main>
  );
}

function Workbench() {
  const { issueId, itemId, version } = useParams();
  const [search, setSearch] = useSearchParams();
  const tab = tabParam(search.get('tab'));
  const sidebarBeside = useMediaQuery(SIDEBAR_BESIDE);
  const sessionBeside = useMediaQuery(SESSION_BESIDE);
  const { layout, update } = useWorkbenchLayout();
  const workbench = useWorkbench();
  // For as long as the Workbench is open, across issues, tabs and plans: the title's count and the notifications.
  useAttentionAlerts(workbench.data, issueId);
  const now = useNow();
  const sidebarPanel = useRef<PanelImperativeHandle>(null);
  const [floating, setFloating] = useState(false);
  // The session pane's turns the user opened: kept across issues and sessions, until a reload.
  const turns = useOpenedTurns();

  // The tab is the sidebar's: the session shown stays.
  const showTab = (next: WorkbenchTab) =>
    setSearch(
      (held) => {
        const changed = new URLSearchParams(held);
        changed.set('tab', next);
        return changed;
      },
      { replace: true },
    );
  const sidebar = (
    <Sidebar
      workbench={workbench}
      tab={tab}
      selected={issueId}
      now={now}
      onCollapse={sidebarBeside ? () => sidebarPanel.current?.collapse() : undefined}
      onPick={sidebarBeside ? undefined : () => setFloating(false)}
    />
  );
  const strip = (onTab: (tab: WorkbenchTab) => void, onExpand: () => void) => (
    <SidebarStrip workbench={workbench} tab={tab} now={now} onTab={onTab} onExpand={onExpand} />
  );
  const detail = (
    <Detail
      issueId={issueId}
      plan={itemId !== undefined && version !== undefined ? { itemId, version } : undefined}
      tab={tab}
      sessionBeside={sessionBeside}
      layout={layout}
      update={update}
      turns={turns}
    />
  );

  return (
    <div data-tall-headers className="flex h-[calc(100dvh-var(--top-banners-height,0px))] flex-col overflow-hidden bg-background text-foreground">
      <div className="flex min-h-0 flex-1">
        {sidebarBeside ? (
          <ResizablePanelGroup id="workbench" orientation="horizontal">
            <OpeningPanel
              id="sidebar"
              panelRef={sidebarPanel}
              opening={layout.sidebarCollapsed ? SIDEBAR_STRIP : layout.sidebar}
              minSize={280}
              maxSize={560}
              collapsible
              collapsedSize={SIDEBAR_STRIP}
              groupResizeBehavior="preserve-pixel-size"
              onResize={folding(
                SIDEBAR_STRIP,
                (width) => update({ sidebar: width, sidebarCollapsed: false }),
                () => update({ sidebarCollapsed: true }),
              )}
              style={{ overflow: 'hidden' }}
            >
              {layout.sidebarCollapsed
                ? strip(
                    (next) => {
                      showTab(next);
                      sidebarPanel.current?.resize(layout.sidebar);
                    },
                    () => sidebarPanel.current?.resize(layout.sidebar),
                  )
                : sidebar}
            </OpeningPanel>
            <ResizableHandle aria-label="调整侧栏宽度" />
            <ResizablePanel id="detail" minSize={600} style={{ overflow: 'hidden' }}>
              {detail}
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <>
            {strip(
              (next) => {
                showTab(next);
                setFloating(true);
              },
              () => setFloating(true),
            )}
            <div className="min-w-0 flex-1 border-l border-panel-edge">{detail}</div>
            <SideSheet
              side="left"
              open={floating}
              onOpenChange={setFloating}
              title="Issue 列表"
              className="w-[22rem] max-w-[85vw]"
            >
              {sidebar}
            </SideSheet>
          </>
        )}
      </div>
    </div>
  );
}

function Detail({
  issueId,
  plan,
  tab,
  sessionBeside,
  layout,
  update,
  turns,
}: {
  issueId: string | undefined;
  plan: { itemId: string; version: string } | undefined;
  tab: WorkbenchTab;
  sessionBeside: boolean;
  layout: WorkbenchLayout;
  update: (changes: Partial<WorkbenchLayout>) => void;
  turns: OpenedTurns;
}) {
  if (!issueId) {
    return (
      <div className="grid h-full place-items-center px-8">
        <div className="max-w-sm text-center">
          <p className="text-[0.9375rem] font-bold">从左侧选一个 Issue</p>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
            选中后，这里是它的情况和要你处理的事，右边是它的会话。
          </p>
        </div>
      </div>
    );
  }
  return (
    <IssueDetail
      key={issueId}
      issueId={issueId}
      plan={plan}
      tab={tab}
      sessionBeside={sessionBeside}
      layout={layout}
      update={update}
      turns={turns}
    />
  );
}

function IssueDetail({
  issueId,
  plan,
  tab,
  sessionBeside,
  layout,
  update,
  turns,
}: {
  issueId: string;
  plan: { itemId: string; version: string } | undefined;
  tab: WorkbenchTab;
  sessionBeside: boolean;
  layout: WorkbenchLayout;
  update: (changes: Partial<WorkbenchLayout>) => void;
  turns: OpenedTurns;
}) {
  const issue = useIssue(issueId);
  const sessionPanel = useRef<PanelImperativeHandle>(null);
  const [drawer, setDrawer] = useState(false);
  const { frame, pinned, pin, seek, seekDone } = useIssueFrame({
    issue: issue.data,
    // Links keep the sidebar's tab; a plan's review goes back to the session shown before it.
    links: {
      issue: (id, session) => v1.workbench(id, tab, session),
      plan: (id, itemId, version) => v1.workbenchPlan(id, itemId, version, tab, pinned),
    },
    sessionBeside,
    openSessionPane: () => {
      if (sessionBeside) unfoldSession(sessionPanel, layout);
      else setDrawer(true);
    },
    openSession: () => setDrawer(true),
    turns,
    activity: {
      activityDetailsHidden: layout.activityDetailsHidden,
      setActivityDetailsHidden: (hidden) => update({ activityDetailsHidden: hidden }),
    },
  });

  if (issue.error) {
    return (
      <div className="px-6 py-6">
        <ApiFault error={issue.error} title="读不到这个 Issue" />
      </div>
    );
  }
  if (!issue.data) {
    return (
      <div className="px-6 py-6">
        <RowsSkeleton rows={3} />
      </div>
    );
  }

  const session = (onCollapse: () => void) => (
    <SessionPane
      issue={issue.data}
      pinned={pinned}
      onPin={pin}
      onCollapse={onCollapse}
      seek={seek}
      onSeekDone={seekDone}
    />
  );

  return (
    <WorkbenchContext value={frame}>
      {plan ? (
        <WorkbenchPlanReview issueId={issueId} itemId={plan.itemId} version={plan.version} />
      ) : sessionBeside ? (
        <IssueBesideSession
          issue={issue.data}
          panelRef={sessionPanel}
          layout={layout}
          update={update}
          session={session}
        />
      ) : (
        <>
          <IssueColumn issue={issue.data} />
          <SideSheet
            side="right"
            open={drawer}
            onOpenChange={setDrawer}
            title="会话"
            className="w-[30rem] max-w-[92vw]"
          >
            {/* The drawer closes by its overlay and Esc as well; the pane's own fold closes it as beside the issue. */}
            {session(() => setDrawer(false))}
          </SideSheet>
        </>
      )}
    </WorkbenchContext>
  );
}

