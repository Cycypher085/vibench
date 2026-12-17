import { ChevronRight, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { activityWhen, type ProjectGlance as Glance } from '@/lib/home.ts';
import { Dot, EmptyBox, HEADING_LINK, HomeBlock } from './parts.tsx';

/** How many projects the home page lists at most; 全部 has the rest. */
const PROJECT_LIMIT = 8;

/**
 * 项目 in the right column: the latest stir first, eight at most, each with how many issues it has
 * and when it last stirred, and at the right the waiting lamp with how many wait on the user and
 * the lamp at work with how many are at work. A row opens the project. No project yet: the way to add one.
 */
export function ProjectGlance({ glances, now }: { glances: Glance[]; now: number }) {
  const today = new Date(now);
  return (
    <HomeBlock
      title="项目"
      count={glances.length}
      action={
        <Link to={v1.projects()} className={HEADING_LINK}>
          全部
        </Link>
      }
    >
      {glances.length === 0 ? (
        <EmptyBox
          action={
            <Button asChild variant="secondary" size="sm">
              <Link to={v1.projects()}>
                <Plus />
                添加项目
              </Link>
            </Button>
          }
        >
          还没有项目
        </EmptyBox>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-panel-edge bg-card">
          {glances.slice(0, PROJECT_LIMIT).map(({ project, issues, lastActivityAt, waiting, working }) => (
            <li key={project.id} data-project-id={project.id} className="border-b border-rule last:border-b-0">
              <Link
                to={v1.project(project.id)}
                className="flex items-center gap-2 px-3.5 py-2.5 transition-colors hover:bg-secondary active:bg-accent"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{project.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {issues} 个 Issue
                    {lastActivityAt && (
                      <>
                        <Dot />
                        <time className="font-mono tabular" dateTime={lastActivityAt}>
                          {activityWhen(lastActivityAt, today)}
                        </time>
                      </>
                    )}
                  </p>
                </div>
                {waiting > 0 && (
                  <span
                    className="flex items-center gap-1 text-xs font-bold tabular"
                    aria-label={`${waiting} 个在等你`}
                  >
                    <Lamp tone="ask" size="sm" />
                    {waiting}
                  </span>
                )}
                {working > 0 && (
                  <span
                    className="flex items-center gap-1 text-xs font-bold tabular"
                    aria-label={`${working} 个在工作`}
                  >
                    <Lamp tone="work" size="sm" />
                    {working}
                  </span>
                )}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </HomeBlock>
  );
}
