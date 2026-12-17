import { cn } from 'cn';
import { useState } from 'react';
import { useDevices, useProjects, useWorkbench } from '@/app/queries.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { TopBar, WIDE_PAGE } from '@/components/panel.tsx';
import { DevicesBlock } from '@/features/home/DeviceQuota.tsx';
import { RecentIssues, WorkingList } from '@/features/home/IssueLists.tsx';
import { BlockSkeleton, ReadFault } from '@/features/home/parts.tsx';
import { ProjectGlance } from '@/features/home/ProjectGlance.tsx';
import { Readouts } from '@/features/home/Readouts.tsx';
import { WaitingBlock } from '@/features/home/WaitingBlock.tsx';
import { useNow } from '@/features/workbench/use-now.ts';
import type { WorkbenchCard } from '@/lib/api/types.ts';
import { type AttentionCategory, type CategoryCounts, categoryCounts } from '@/lib/attention.ts';
import { homeReadouts, projectGlances, recentCards, waitingCards, workingCards } from '@/lib/home.ts';

/**
 * 首页 (the home-and-projects spec「首页」): the four readouts; on the left what waits on the user,
 * what is at work and what was touched lately; on the right the projects, then the devices and
 * their quota. Two columns from 1024px, one below, in that order. Three reads, each on its own: its
 * place is grey while it is read and a fault with 再试一次 when it fails, the others standing. The
 * issues are the Workbench's cards, kept up to date by the pushes as the Workbench's are.
 *
 * Which category of 轮到你 is looked at is held here, for the readout's counts and the block's
 * strip and tags alike, and only while the page is open: back on it later it is all of them again.
 */
export function HomePage() {
  const workbench = useWorkbench();
  const projects = useProjects();
  const devices = useDevices();
  const now = useNow();
  const today = new Date(now);
  const cards = workbench.data?.cards;
  const readouts = homeReadouts(cards, devices.data, today);
  const categoryOf = useCategoryOf();
  const waiting = cards && waitingCards(cards, today);
  const counts = waiting && categoryCounts(waiting, categoryOf);
  const [category, setCategory] = useState<AttentionCategory | null>(null);
  const title = '旧版首页';
  // The category looked at is all handled: all of them again, in this render, never a frame of an empty list.
  if (category !== null && counts && counts[category] === 0) setCategory(null);

  return (
    <>
      <TopBar crumbs={[{ label: title }]} wide />
      <main className={cn('mx-auto w-full space-y-6 px-4 pt-5 pb-16', WIDE_PAGE)}>
        <Readouts
          readouts={readouts}
          issuesPending={workbench.isPending}
          devicesPending={devices.isPending}
          categories={counts}
          category={category}
          onCategory={setCategory}
        />
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:items-start">
          <div data-home-column="issues" className="min-w-0 space-y-6">
            {workbench.isPending ? (
              <BlockSkeleton rows={4} />
            ) : workbench.error ? (
              <ReadFault
                error={workbench.error}
                title="读不到 Issue 概况"
                onRetry={() => void workbench.refetch()}
                retrying={workbench.isFetching}
              />
            ) : (
              <Issues
                cards={workbench.data.cards}
                waiting={waiting!}
                counts={counts!}
                category={category}
                onCategory={setCategory}
                projectNames={names(workbench.data.projects)}
                now={now}
              />
            )}
          </div>
          <aside data-home-column="system" className="min-w-0 space-y-6">
            {projects.isPending ? (
              <BlockSkeleton rows={3} />
            ) : projects.error ? (
              <ReadFault
                error={projects.error}
                title="读不到项目"
                onRetry={() => void projects.refetch()}
                retrying={projects.isFetching}
              />
            ) : (
              <ProjectGlance glances={projectGlances(projects.data, cards ?? [], today)} now={now} />
            )}
            {devices.isPending ? (
              <BlockSkeleton rows={2} height="h-24" />
            ) : devices.error ? (
              <ReadFault
                error={devices.error}
                title="读不到设备"
                onRetry={() => void devices.refetch()}
                retrying={devices.isFetching}
              />
            ) : (
              <DevicesBlock devices={devices.data} now={now} />
            )}
          </aside>
        </div>
      </main>
    </>
  );
}

function Issues({
  cards,
  waiting,
  counts,
  category,
  onCategory,
  projectNames,
  now,
}: {
  cards: WorkbenchCard[];
  waiting: WorkbenchCard[];
  counts: CategoryCounts;
  category: AttentionCategory | null;
  onCategory: (category: AttentionCategory | null) => void;
  projectNames: Map<string, string>;
  now: number;
}) {
  const today = new Date(now);
  const working = workingCards(cards, today);
  const shown = new Set([...waiting, ...working].map((card) => card.issue.id));
  return (
    <>
      <WaitingBlock
        cards={waiting}
        counts={counts}
        category={category}
        onCategory={onCategory}
        projectNames={projectNames}
        now={now}
      />
      <WorkingList cards={working} projectNames={projectNames} now={now} />
      <RecentIssues cards={recentCards(cards, shown, today)} projectNames={projectNames} now={now} />
    </>
  );
}

function names(projects: { id: string; name: string }[]): Map<string, string> {
  return new Map(projects.map((project) => [project.id, project.name]));
}
