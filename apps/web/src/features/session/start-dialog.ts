import { sync } from '@/app/runtime.ts';
import type { StartResult } from '@/lib/api/types.ts';

/**
 * A start from a dialog (新建会话, 合并) that answered 2xx: the session was made, though its start may
 * have failed (startError). The dialog closes either way, so the same dialog cannot make a second one;
 * a failed start shows where a failed start always does, on the new main session, retried from there
 * (kb/docs/web/workbench.md「启动的结果」). `onCreated`: the page goes to the new main session, not when
 * the start was queued (kb/docs/web/workbench.md「主分支」): no session yet, the page stays on the queue.
 */
export function startedInDialog(
  result: StartResult,
  { onClose, onCreated }: { onClose: () => void; onCreated?: () => void },
): void {
  sync.storeIssue(result.issue);
  if (result.issue.run.status !== 'waiting') onCreated?.();
  onClose();
}
