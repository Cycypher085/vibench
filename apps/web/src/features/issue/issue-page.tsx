import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useHomePath } from '@/components/app-header.tsx';
import { ApiFault, FaultBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { IssueLinks } from '@/features/workbench/workbench-context.ts';
import { ApiError } from '@/lib/api/client.ts';

// What the issue page, the session page under it and the review of a plan on a desktop share.

/**
 * The issue page's own addresses, for the parts of the Workbench it shows. A plan's review keeps the
 * session shown beside the issue (`shown`), which going back from it shows again.
 */
export function issueLinks(shown: () => string | undefined = () => undefined): IssueLinks {
  return {
    issue: (issueId, session) => v1.issue(issueId, session),
    plan: (issueId, itemId, version) => v1.planReview(issueId, itemId, version, shown()),
  };
}

/**
 * What the issue page hands the session page as it goes there, and back: the cursor for the
 * composer (回复), the entry to find (在会话里看), and going back to 待你处理 (a request the pending
 * action answers).
 */
export interface SessionPageState {
  focus?: boolean;
  seek?: number | null;
  toPending?: boolean;
}

/**
 * The page filling the screen below the top bar, which does not scroll: the columns and the session
 * pane in it scroll in their own containers. The notices above it (TopBanners) take their share.
 */
export function IssueFill({ top, children }: { top: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-[calc(100dvh-var(--top-banners-height,0px))] flex-col overflow-hidden bg-background">
      {top}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

/**
 * The issue before it is read (grey placeholders filling the page), when it cannot be read (the
 * error and 再试一次), and when there is no such issue.
 */
export function IssueUnread({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const home = useHomePath();
  if (error === undefined) {
    return (
      <div aria-label="读取中" className="flex min-h-0 flex-1 gap-4 px-5 pt-4">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="h-20 animate-pulse rounded-lg bg-muted" />
          <div className="h-36 animate-pulse rounded-lg bg-muted" />
          <div className="h-28 animate-pulse rounded-lg bg-muted" />
        </div>
        <div className="hidden w-[30rem] shrink-0 animate-pulse rounded-lg bg-muted lg:block" />
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-4">
      {error instanceof ApiError && error.code === 'not_found' ? (
        <FaultBox title="没有这个 Issue" code={error.code} detail="它可能已经被删除，或者地址写错了。">
          <Button asChild variant="secondary">
            <Link to={home}>回到首页</Link>
          </Button>
        </FaultBox>
      ) : (
        <ApiFault error={error} title="读不到这个 Issue">
          <Button variant="secondary" onClick={onRetry}>
            再试一次
          </Button>
        </ApiFault>
      )}
    </div>
  );
}
