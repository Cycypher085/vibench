import { useMutation } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useIssueItems } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { Issue, Session } from '@/lib/api/types.ts';
import { deleteState, issueSessions } from '@/lib/session-state.ts';

const REMOVAL_DESCRIPTION =
  '只删 Vibench 里的记录：这条会话的时间线，以及它交的 plan、产物和验证 / Code Review 报告。代码、worktree 和 Agent 本地的会话记录都不动，删除后不能恢复。';

/**
 * Both entry points ask in place, and keep a failed deletion at that entry point. While the session
 * cannot be deleted the button looks dimmed but still takes a press, which shows why under it (a
 * second press hides it): the reason is not on the card all the time a session works.
 */
export function useSessionRemoval(
  issue: Issue,
  session: Session,
  number: number,
  onDeleted: () => void,
  iconOnly = false,
) {
  const [confirming, setConfirming] = useState(false);
  // The reason the user pressed the dimmed button for; a different reason waits for its own press.
  const [asked, setAsked] = useState<string | null>(null);
  const reasonId = useId();
  const state = deleteState(issue, session);
  if (!state.disabled && asked !== null) setAsked(null);
  // An open confirmation whose session started working meanwhile says why its button is dimmed.
  const reason = state.disabled && (confirming || asked === state.reason) ? state.reason : undefined;
  const items = useIssueItems(issue.id).data;
  const executedPlan = items?.some(
    (item) => item.type === 'plan' && item.versions.some((v) => v.executionSessionId === session.id),
  );
  const removal = useMutation({
    mutationFn: () => api.deleteSession(session.id),
    onSuccess: (updated) => {
      sync.dropSessions(issue.id, [session.id]);
      sync.storeIssue(updated);
      onDeleted();
    },
  });
  const trigger = (
    <Button
      variant="ghost"
      size={iconOnly ? 'icon' : 'xs'}
      aria-label="删除会话"
      disabled={removal.isPending}
      aria-disabled={state.disabled || undefined}
      aria-describedby={reason !== undefined ? reasonId : undefined}
      className="aria-disabled:opacity-45 aria-disabled:hover:bg-transparent aria-disabled:active:translate-y-0"
      onClick={() => {
        if (state.disabled) {
          setAsked(asked === state.reason ? null : state.reason);
          return;
        }
        removal.reset();
        setConfirming(true);
      }}
    >
      <Trash2 className="size-4" />
      {!iconOnly && '删除会话'}
    </Button>
  );
  const feedback = (
    <>
      {reason !== undefined && (
        <p id={reasonId} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          {reason}
        </p>
      )}
      {confirming && (
        <CautionBox>
          <p className="font-bold">
            删除会话 #{number} {session.name}？
          </p>
          <p>{REMOVAL_DESCRIPTION}</p>
          {executedPlan && <p>它执行的那版 plan 会回到等你审阅。</p>}
          {issueSessions(issue).length === 1 && <p>这是最后一条会话，删除后 Issue 回到草稿。</p>}
          {removal.error && <ApiFault title="没有删除" error={removal.error} />}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={state.disabled || removal.isPending} onClick={() => removal.mutate()}>
              {removal.isPending ? '删除中…' : '删除会话'}
            </Button>
            <Button variant="ghost" disabled={removal.isPending} onClick={() => setConfirming(false)}>
              先不
            </Button>
          </div>
        </CautionBox>
      )}
    </>
  );
  return { trigger, feedback };
}
