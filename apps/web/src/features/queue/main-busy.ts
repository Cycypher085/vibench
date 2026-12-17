import type { Notice } from '@/components/desk-notice.tsx';
import { ApiError } from '@/lib/api/client.ts';
import { holderLabel, holderState } from '@/lib/main-branch.ts';

/**
 * 409 main_branch_busy as the dialogs ask it (kb/docs/web/workbench.md「主分支」): 主分支被占用, the
 * issues in the way one a line, each opening it (`href`, the page's own: useIssueHref), and what can
 * be done, 排队 first. Nothing for another error.
 */
export function mainBusyNotice(
  error: unknown,
  actions: NonNullable<Notice['actions']>,
  note: string,
  href: (issueId: string) => string,
): Notice | undefined {
  if (!(error instanceof ApiError) || error.code !== 'main_branch_busy') return undefined;
  const links = (error.issues ?? []).map((holder) => ({ label: holderLabel(holder), to: href(holder.id), after: ` · ${holderState(holder)}` }));
  return { tone: 'caution', title: '主分支被占用', links, note, actions };
}
