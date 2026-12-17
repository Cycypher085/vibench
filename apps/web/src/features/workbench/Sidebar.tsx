import type { UseQueryResult } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  Activity,
  CheckCheck,
  Columns3,
  Inbox,
  ListPlus,
  type LucideIcon,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { CategoryFilter } from '@/components/attention-filter.tsx';
import { AccountMenu, HomeButton } from '@/components/app-header.tsx';
import { ApiFault, Lamp, RowsSkeleton } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { WorkbenchList } from '@/lib/api/types.ts';
import { type AttentionCategory, cardsInCategory, categoryCounts } from '@/lib/attention.ts';
import { groupCards, tabCards, tabCounts, type WorkbenchTab } from '@/lib/workbench.ts';
import { type HeldPlace, heldPlace, nextHeldPlace, withLingering } from '@/lib/workbench-view.ts';
import { NewIssueButton } from '@/features/issue-form/NewIssueButton.tsx';
import { IssueCard } from './IssueCard.tsx';
import { TABS } from './workbench-context.ts';

const TAB_ICON: Record<WorkbenchTab, LucideIcon> = {
  attention: Inbox,
  working: Activity,
  hold: ListPlus,
  ended: CheckCheck,
};

/** The tab link keeps whatever the detail area shows, the session it shows too: only the tab changes. */
function useTabLink() {
  const location = useLocation();
  return (tab: WorkbenchTab) => {
    const search = new URLSearchParams(location.search);
    search.set('tab', tab);
    return { pathname: location.pathname, search: `?${search}` };
  };
}

/**
 * The Workbench's sidebar: four tabs that between them hold every issue once, with their counts,
 * and the issues of the shown tab grouped by project. The selected card that leaves the tab (the
 * user handled it, ended it…) stays where it was, faded, until another card is selected or the
 * tab changes. `onCollapse` folds it to the strip; `onPick` closes it where it floats over the page.
 *
 * Under 轮到你, one category can be looked at alone, from the strip under the tabs or a card's tag:
 * a project left with no card is not shown, the card left behind stays, and the tabs' counts do
 * not change. Another tab, and back, is all of them again.
 */
export function Sidebar({
  workbench,
  tab,
  selected,
  now,
  onCollapse,
  onPick,
}: {
  workbench: UseQueryResult<WorkbenchList>;
  tab: WorkbenchTab;
  selected: string | undefined;
  now: number;
  onCollapse?: () => void;
  onPick?: () => void;
}) {
  const tabLink = useTabLink();
  const categoryOf = useCategoryOf();
  const cards = workbench.data?.cards ?? [];
  const projects = workbench.data?.projects ?? [];
  const counts = tabCounts(cards, now);
  const waiting = categoryCounts(tabCards(cards, 'attention', now), categoryOf);
  // The category looked at belongs to the tab it was picked in: another tab, or all of it handled, is all of them again.
  const [looking, setLooking] = useState<{ tab: WorkbenchTab; category: AttentionCategory | null }>({
    tab,
    category: null,
  });
  if (looking.tab !== tab || (looking.category !== null && waiting[looking.category] === 0))
    setLooking({ tab, category: null });
  const category = looking.tab === tab && tab === 'attention' ? looking.category : null;
  const look = (next: AttentionCategory | null) => setLooking({ tab, category: next });
  // Filtered before grouping, so a project left with no card has no group; the card left behind comes from all of them.
  const groups = groupCards(cardsInCategory(cards, category, categoryOf), tab, projects, now);
  // Where the selected card stands while it is in the tab: the place it keeps once it leaves, until another card or tab.
  const [held, setHeld] = useState<HeldPlace>();
  const next = nextHeldPlace(held, heldPlace(groups, selected, tab), selected, tab);
  if (!samePlace(next, held)) setHeld(next);
  const shown = withLingering(groups, next, cards, selected, tab, projects, now);
  const about = TABS.find((held) => held.tab === tab)!;

  return (
    <nav aria-label="Issue 列表" className="flex h-full min-h-0 flex-col bg-background">
      {/* As the other pages' top bar: where this is on the left, in the crumbs' size; the way home and the menu on the right. */}
      <header className="flex h-13 shrink-0 items-center gap-0.5 border-b border-panel-edge px-2">
        <h1 className="min-w-0 flex-1 truncate px-1.5 text-[0.9375rem] font-bold tracking-[0.01em]">Workbench</h1>
        <HomeButton />
        <AccountMenu variant="workbench" />
        {onCollapse && (
          <Button variant="ghost" size="icon" aria-label="收起侧栏" title="收起侧栏" onClick={onCollapse}>
            <PanelLeftClose className="size-4.5" />
          </Button>
        )}
      </header>

      <div className="shrink-0 px-3 pt-3 pb-2">
        <div
          role="tablist"
          aria-label="Issue 分组"
          className="grid grid-cols-4 overflow-hidden rounded-md border border-input bg-secondary"
        >
          {TABS.map((held) => {
            const current = held.tab === tab;
            return (
              <Link
                key={held.tab}
                role="tab"
                aria-selected={current}
                aria-label={`${held.label}，${counts[held.tab]} 个`}
                to={tabLink(held.tab)}
                replace
                className={cn(
                  'flex h-11 min-w-0 items-center justify-center gap-1.5 border-l border-input px-1 text-[0.8125rem] font-semibold transition-colors duration-150 ease-out outline-none first:border-l-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                  current ? 'pressed-in' : 'text-foreground hover:bg-card',
                )}
              >
                {held.tab === 'attention' && counts.attention > 0 && <Lamp tone="ask" size="sm" />}
                <span className="truncate">{held.label}</span>
                <span className="text-xs tabular opacity-80">{counts[held.tab]}</span>
              </Link>
            );
          })}
        </div>
        {tab === 'attention' && workbench.data && waiting.total > 0 && (
          <CategoryFilter compact counts={waiting} value={category} onChange={look} className="mt-2" />
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-6" role="tabpanel" aria-label={about.label}>
        {workbench.error ? (
          <ApiFault error={workbench.error} title="读不到 Workbench 的 Issue">
            <Button variant="secondary" size="sm" onClick={() => void workbench.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        ) : !workbench.data ? (
          <RowsSkeleton rows={4} />
        ) : projects.length === 0 ? (
          <Empty title="还没有项目" hint="添加项目后就可以新建 Issue。">
            <Button asChild variant="secondary" size="sm" className="mt-3">
              <Link to={v1.addProject()}>去添加项目</Link>
            </Button>
          </Empty>
        ) : shown.length === 0 ? (
          <Empty title={about.empty} hint={about.hint} />
        ) : (
          <div className="space-y-5">
            {shown.map((group) => (
              <section key={group.project.id} aria-label={group.project.name}>
                <div className="mb-1.5 flex items-center gap-1">
                  <h2 className="min-w-0 flex-1 truncate text-sm font-bold">{group.project.name}</h2>
                  <span className="mr-1 text-xs text-muted-foreground tabular">{group.cards.length}</span>
                  {/* Opens the pinned window, the Workbench stays (the ＋ in the top bar of the other pages). */}
                  <NewIssueButton projectId={group.project.id} variant="group" />
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${group.project.name} 的看板`}
                    title="看板"
                  >
                    <Link to={v1.projectBoard(group.project.id)}>
                      <Columns3 />
                    </Link>
                  </Button>
                </div>
                <ul className="divide-y divide-rule overflow-hidden rounded-lg border border-panel-edge bg-card">
                  {group.cards.map(({ card, lingering }) => (
                    <IssueCard
                      key={card.issue.id}
                      card={card}
                      tab={tab}
                      selected={card.issue.id === selected}
                      lingering={lingering}
                      now={now}
                      onPick={onPick}
                      category={category}
                      onCategory={look}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}

function samePlace(a: HeldPlace | undefined, b: HeldPlace | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.issueId === b.issueId &&
    a.tab === b.tab &&
    a.projectId === b.projectId &&
    a.groupIndex === b.groupIndex &&
    a.index === b.index &&
    a.draft === b.draft
  );
}

function Empty({ title, hint, children }: { title: string; hint: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-input px-4 py-6 text-center">
      <p className="text-sm font-bold">{title}</p>
      <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">{hint}</p>
      {children}
    </div>
  );
}

/**
 * The sidebar folded to a strip: the four tabs as icons with their counts. Pressing one opens the
 * sidebar on that tab, beside the page or over it.
 */
export function SidebarStrip({
  workbench,
  tab,
  now,
  onTab,
  onExpand,
}: {
  workbench: UseQueryResult<WorkbenchList>;
  tab: WorkbenchTab;
  now: number;
  onTab: (tab: WorkbenchTab) => void;
  onExpand: () => void;
}) {
  const counts = tabCounts(workbench.data?.cards ?? [], now);
  return (
    <nav
      aria-label="Issue 列表（收起）"
      className="flex h-full w-14 shrink-0 flex-col items-center gap-1 bg-background py-1.5"
    >
      <HomeButton />
      <AccountMenu variant="workbench" side="right" />
      <Button variant="ghost" size="icon" aria-label="展开侧栏" title="展开侧栏" onClick={onExpand}>
        <PanelLeftOpen className="size-4.5" />
      </Button>
      <div className="my-1 h-px w-8 bg-panel-edge" />
      {TABS.map((held) => {
        const Icon = TAB_ICON[held.tab];
        const current = held.tab === tab;
        const count = counts[held.tab];
        return (
          <button
            key={held.tab}
            type="button"
            onClick={() => onTab(held.tab)}
            aria-label={`${held.label}，${count} 个`}
            aria-pressed={current}
            title={held.label}
            className={cn(
              'flex w-11 flex-col items-center gap-1 rounded-md py-2 transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring',
              current ? 'pressed-in' : 'text-foreground hover:bg-accent',
            )}
          >
            <Icon className="size-4.5" aria-hidden />
            {held.tab === 'attention' && count > 0 && !current ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-sm bg-plate px-1 text-xs leading-none font-bold text-plate-ink tabular">
                {count}
              </span>
            ) : (
              <span className="text-xs leading-5 font-bold tabular">{count}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
