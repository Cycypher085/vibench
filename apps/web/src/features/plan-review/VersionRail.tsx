import { cn } from 'cn';
import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useInPlace } from '@/components/panel.tsx';
import type { IssueItem, IssueItemVersion } from '@/lib/api/types.ts';
import { planPlate, planView, versionLabel } from '@/lib/plan-review.ts';
import { neighbours } from '@/lib/plan-versions.ts';

/**
 * The versions of the plan, when there is more than one: a segment for each, the one shown pressed
 * in, like the tabs of the question card. Another version takes this one's place, so that back
 * still leaves for the issue page.
 */
export function VersionRail({
  issueId,
  item,
  version,
  versionLink,
}: {
  issueId: string;
  item: IssueItem;
  version: IssueItemVersion;
  /** The address of another version; the review page's own when not given. */
  versionLink?: (number: number) => string;
}) {
  const inPlace = useInPlace();
  const shown = useRef<HTMLAnchorElement>(null);
  // With many versions the strip scrolls sideways: the one shown is brought into it.
  useLayoutEffect(() => {
    shown.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, []);
  if (neighbours(item, version).count < 2) return null;
  const versions = item.versions.toSorted((a, b) => a.version - b.version);
  return (
    <nav aria-label="plan 的版本" className="flex items-center gap-3">
      <ol className="flex min-w-0 overflow-x-auto rounded-md border border-input bg-secondary">
        {versions.map((held) => {
          const current = held.id === version.id;
          const view = planView(held);
          return (
            <li key={held.id} className="shrink-0 border-l border-input first:border-l-0">
              <Link
                ref={current ? shown : undefined}
                to={versionLink ? versionLink(held.version) : v1.planReview(issueId, item.id, held.version)}
                {...inPlace}
                aria-current={current ? 'page' : undefined}
                aria-label={`${versionLabel(held.version)}，${view.kind === 'unknown' ? '读不懂' : planPlate(view)}`}
                className={cn(
                  'flex h-10 min-w-13 items-center justify-center px-3 text-sm font-semibold tabular transition-colors duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                  current ? 'pressed-in' : 'text-foreground hover:bg-card',
                )}
              >
                {versionLabel(held.version)}
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="shrink-0 text-[0.8125rem] text-muted-foreground tabular">{`共 ${versions.length} 版`}</p>
    </nav>
  );
}
