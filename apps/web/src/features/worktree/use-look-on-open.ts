import { useEffect } from 'react';
import { useDevices } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import type { Issue } from '@/lib/api/types.ts';
import { worktreeOf } from '@/lib/worktree.ts';

/** Not looked at again on opening within this long of the last look (kb/docs/server-api.md「查看与刷新」). */
const OPEN_LOOK_GAP_MS = 60_000;

/** When this page load last asked to look at an issue's worktree on opening it, by issue id. */
const lastOpenLook = new Map<string, number>();

/**
 * Opening a worktree issue asks git once how its branch stands (Issue #77), so the column's 落后 is
 * current: only an open issue's worktree in use, its master online, and not within a minute of the
 * last look or of asking. Quiet: a look that fails says so on the card already (`worktree.problem`),
 * a refused one is the next opening's to try. The look does not move the issue's `updatedAt`.
 */
export function useLookOnOpen(issue: Issue): void {
  const devices = useDevices();
  const worktree = worktreeOf(issue);
  const master = devices.data?.find((device) => device.id === worktree?.deviceId);
  const ready =
    worktree?.state === 'active' && master?.online === true && !['done', 'cancelled'].includes(issue.run.status);
  const checkedAt = worktree?.observation?.checkedAt;
  const id = issue.id;
  useEffect(() => {
    if (!ready) return;
    const now = Date.now();
    if (now - (lastOpenLook.get(id) ?? 0) < OPEN_LOOK_GAP_MS) return;
    if (checkedAt && now - Date.parse(checkedAt) < OPEN_LOOK_GAP_MS) return;
    lastOpenLook.set(id, now);
    api.refreshWorktree(id).then(
      (next) => sync.storeIssue(next),
      () => undefined,
    );
    // checkedAt is read as it is when the issue opens or its master comes online, not followed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready]);
}
