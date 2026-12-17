import { useMutation } from '@tanstack/react-query';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import type { Issue } from '@/lib/api/types.ts';
import { clearState, issueSessions } from '@/lib/session-state.ts';

export function ClearSessionsConfirm({
  issue,
  onClose,
  onDeleted,
}: {
  issue: Issue;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const state = clearState(issue);
  const removal = useMutation({
    mutationFn: () => api.deleteSessions(issue.id),
    onSuccess: (updated) => {
      sync.dropSessions(
        issue.id,
        issueSessions(issue).map((s) => s.id),
      );
      sync.storeIssue(updated);
      onDeleted();
      onClose();
    },
  });
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !removal.isPending) onClose();
      }}
    >
      <SheetContent
        onEscapeKeyDown={(e) => {
          if (removal.isPending) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (removal.isPending) e.preventDefault();
        }}
      >
        <SheetHeader>
          <SheetTitle>清空全部 {issueSessions(issue).length} 条会话？</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 px-4 pt-1 pb-5">
          <SheetDescription>
            只删 Vibench 里的记录：全部会话的时间线，以及它们交的 plan、产物和验证 / Code Review 报告。代码、worktree 和
            Agent 本地的会话记录都不动，删除后不能恢复。
          </SheetDescription>
          <p className="text-sm leading-relaxed">
            Issue 回到草稿，像刚创建时一样；worktree 和分支保留，再次启动会接着用。
          </p>
          {state.disabled && <p className="text-sm text-muted-foreground">{state.reason}</p>}
          {removal.error && <ApiFault title="没有删除" error={removal.error} />}
          <div className="flex flex-wrap gap-2">
            <Button disabled={state.disabled || removal.isPending} onClick={() => removal.mutate()}>
              {removal.isPending ? '清空中…' : '清空会话'}
            </Button>
            <Button variant="ghost" disabled={removal.isPending} onClick={onClose}>
              先不
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
