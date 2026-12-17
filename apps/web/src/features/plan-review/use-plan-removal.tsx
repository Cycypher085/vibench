import { useMutation } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useIssueItems } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { Issue, IssueItem, IssueItemVersion, ItemRemoval } from '@/lib/api/types.ts';
import { versionLabel } from '@/lib/plan-review.ts';
import { versionLeft } from '@/lib/plan-versions.ts';

const PLAN_REMOVAL_DESCRIPTION =
  '删掉它的全部版本、批注和动态里的记录，删除后不能恢复。工作目录里的 plan 文件、代码和会话都不动；之后再交上的 plan 从 V1 开始。';

const VERSION_REMOVAL_DESCRIPTION =
  '只删这一版和它的批注，动态里这一版的记录一起删掉，其余版本不变；这个版本号以后不会再用。';

/** What the confirmation deletes: the version on the page, or the plan with all its versions. */
type Scope = 'version' | 'all';

/**
 * Deleting the issue's plan from its review page: the button goes in the toolbar, the confirmation
 * and a refusal (409 plan_busy says why) above the plan. With more than one version it deletes the
 * version on the page or all of them; with one, the plan. A version deleted, the page goes to the
 * newest left (useLeaveDeletedVersion); the plan deleted, it leaves (useLeaveDeletedPlan); as they
 * do when it happens elsewhere.
 */
export function usePlanRemoval(issueId: string, item: IssueItem, version: IssueItemVersion, wide: boolean) {
  const [confirming, setConfirming] = useState(false);
  const removal = useMutation({
    mutationFn: async (scope: Scope): Promise<{ issue: Issue; deleted: ItemRemoval }> =>
      scope === 'all'
        ? { issue: await api.deletePlan(issueId, item.id), deleted: { itemIds: [item.id], versionIds: [] } }
        : api.deletePlanVersion(issueId, item.id, version.version),
    onSuccess: ({ issue, deleted }) => {
      sync.applyRemoval(issueId, deleted);
      sync.storeIssue(issue);
    },
  });
  const count = item.versions.length;
  const shown = versionLabel(version.version);
  const remove = (scope: Scope, label: string, variant?: 'secondary') => (
    <Button type="button" variant={variant} disabled={removal.isPending} onClick={() => removal.mutate(scope)}>
      {removal.isPending && removal.variables === scope ? '删除中…' : label}
    </Button>
  );
  const trigger = (
    <Button
      type="button"
      variant="ghost"
      size={wide ? 'sm' : 'icon-sm'}
      aria-label={wide ? undefined : '删除 plan'}
      disabled={removal.isPending}
      onClick={() => {
        removal.reset();
        setConfirming(true);
      }}
    >
      <Trash2 className="size-4" />
      {wide && '删除 plan'}
    </Button>
  );
  const feedback = confirming && (
    <CautionBox>
      {count > 1 ? (
        <>
          <p className="font-bold">删除 plan？</p>
          <p>
            <span className="font-semibold">删除这一版（{shown}）</span>：{VERSION_REMOVAL_DESCRIPTION}
          </p>
          <p>
            <span className="font-semibold">删除全部 {count} 版</span>：{PLAN_REMOVAL_DESCRIPTION}
          </p>
        </>
      ) : (
        <>
          <p className="font-bold">删除这个 plan（共 {count} 版）？</p>
          <p>{PLAN_REMOVAL_DESCRIPTION}</p>
        </>
      )}
      {removal.error && <ApiFault title="没有删除" error={removal.error} />}
      <div className="mt-3 flex flex-wrap gap-2">
        {count > 1 ? (
          <>
            {remove('version', `删除这一版（${shown}）`)}
            {remove('all', `删除全部 ${count} 版`, 'secondary')}
          </>
        ) : (
          remove('all', '删除 plan')
        )}
        <Button type="button" variant="ghost" disabled={removal.isPending} onClick={() => setConfirming(false)}>
          先不
        </Button>
      </div>
    </CautionBox>
  );
  return { trigger, feedback };
}

/**
 * The plan was deleted, on this page or elsewhere (the push): a page of one of its versions goes
 * back to where it was opened from. True while it does, for the page to show nothing meanwhile.
 */
export function useLeaveDeletedPlan(issueId: string, itemId: string, back: string): boolean {
  const items = useIssueItems(issueId);
  const navigate = useNavigate();
  const deleted =
    items.data !== undefined && !items.data.some((item) => item.id === itemId) && sync.isDeletedItem(itemId);
  useEffect(() => {
    if (deleted) void navigate(back, { replace: true });
  }, [deleted, back, navigate]);
  return deleted;
}

/**
 * The version on the page was deleted alone, on this page or elsewhere (the push): the page goes to
 * the newest version left, in place of this one (`link` makes its address). True while it does,
 * for the page to show nothing meanwhile.
 */
export function useLeaveDeletedVersion(
  issueId: string,
  itemId: string,
  number: number,
  link: (version: number) => string,
): boolean {
  const items = useIssueItems(issueId);
  const navigate = useNavigate();
  const next = versionLeft(items.data, itemId, number, sync.isDeletedNumber(itemId, number));
  const to = next && link(next.version);
  useEffect(() => {
    if (to) void navigate(to, { replace: true });
  }, [to, navigate]);
  return next !== undefined;
}
