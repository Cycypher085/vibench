import { Plus } from 'lucide-react';
import { cn } from 'cn';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useProject, useProjects } from '@/app/queries.ts';
import { dock } from '@/app/runtime.ts';
import { NARROW_NAME } from '@/components/app-header.tsx';
import { Button } from '@/components/ui/button';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { opensInPlace, quickProject } from '@/lib/quick-issue.ts';
import { quickNote } from './quick-note.ts';

type SheetModule = typeof import('./QuickIssueSheet.tsx');
let loaded: SheetModule | undefined;
const load = () => import('./QuickIssueSheet.tsx').then((module) => (loaded = module));
const LazySheet = lazy(() => load().then((module) => ({ default: module.QuickIssueSheet })));

/**
 * The ＋ on the right of the top bar, and beside a project in the Workbench sidebar: a link to a new
 * issue's page, which a plain click opens in place instead, the pinned window from 1024px, the quick
 * sheet narrower. Its project is the page's (`projectId`), else the one `quickProject` picks; it can
 * be changed in the sheet or the window. Without any project it leads to the projects, to add one;
 * before they are read, with no project on the page, it waits. A click with a modifier, or while a
 * pinned form is being submitted, follows the link.
 *
 * `icon`: a phone's top bar; `bar`: the top bar from 640px, ＋ 新建 Issue, the ＋ alone when
 * `compact`; `group`: a sidebar group's, named after its project.
 */
export function NewIssueButton({
  projectId,
  variant = 'icon',
  compact = false,
  className,
}: {
  projectId?: string;
  variant?: 'icon' | 'bar' | 'group';
  compact?: boolean;
  className?: string;
}) {
  const projects = useProjects().data;
  const groupName = useProject(variant === 'group' ? projectId : undefined).data?.name;
  const wide = useMediaQuery(SESSION_BESIDE);
  // Each opening is a sheet of its own (`serial`): a closed one stays mounted to slide away.
  const [sheet, setSheet] = useState<{ id: string; projectId: string; serial: number } | null>(null);
  // Fetched ahead where it opens, the sheet opens within the tap: on iOS only then does its title field bring up the keyboard.
  useEffect(() => {
    if (!wide) void load();
  }, [wide]);
  const label = variant === 'group' ? `在 ${groupName ?? '项目'} 新建 Issue` : '新建 Issue';
  // Where the link goes: the page's project or the first in the picker's order; the projects without any.
  const linked = quickProject({ trail: projectId, projects: projects ?? [], entries: [], place: 'window' });
  const waiting = linked === undefined && projects === undefined;
  const to = linked ? v1.newIssue(linked) : v1.addProject();
  const Sheet = loaded?.QuickIssueSheet ?? LazySheet;
  return (
    <>
      <Button
        asChild
        variant={variant === 'bar' ? 'secondary' : 'ghost'}
        size={variant === 'icon' ? 'icon' : variant === 'group' || compact ? 'icon-sm' : 'sm'}
        className={className}
      >
        <Link
          to={to}
          aria-label={label}
          title={variant === 'bar' && !compact ? undefined : label}
          aria-disabled={waiting || undefined}
          className={cn(waiting && 'opacity-50')}
          onClick={(event) => {
            if (waiting) return event.preventDefault();
            if (!linked || !opensInPlace(event) || dock.get().busy) return;
            const place = wide ? 'window' : 'sheet';
            const target = quickProject({
              trail: projectId,
              projects: projects ?? [],
              entries: dock.get().entries,
              place,
            });
            if (!target) return;
            event.preventDefault();
            const id = quickNote(target, place);
            if (wide) dock.open(id, 'field');
            else setSheet((held) => ({ id, projectId: target, serial: (held?.serial ?? 0) + 1 }));
          }}
        >
          <Plus />
          {variant === 'bar' && !compact && <span className={NARROW_NAME}>新建 Issue</span>}
        </Link>
      </Button>
      {sheet && (
        <Suspense fallback={null}>
          <Sheet key={sheet.serial} entryId={sheet.id} projectId={sheet.projectId} current={projectId} />
        </Suspense>
      )}
    </>
  );
}
