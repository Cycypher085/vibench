import { useMutation } from '@tanstack/react-query';
import { useDeviceName, useProject } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { Issue } from '@/lib/api/types.ts';
import { ApiFault } from '@/components/panel.tsx';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';

export function SwitchToWorktreeDialog({ issue, onClose }: { issue: Issue; onClose: () => void }) {
  const change = useMutation({ mutationFn: (acknowledgeDirty: boolean) => api.switchToWorktree(issue.id, { acknowledgeDirty }), onSuccess: result => { sync.storeIssue(result); onClose(); } });
  const dirty = change.error instanceof ApiError && change.error.code === 'master_dirty';
  // The worktree is made on the master: a privacy prompt that holds it names that device.
  const master = useDeviceName(useProject(issue.projectId).data?.deviceId);
  return <Sheet open onOpenChange={open => { if (!open && !change.isPending) onClose(); }}><SheetContent>
    <SheetHeader><SheetTitle>改成 worktree</SheetTitle></SheetHeader>
    <SheetDescription className="px-4">在主设备上从项目目录当前的分支新建 worktree，任务分支是 {issue.run.taskBranch}。之后新开的会话（执行、新建会话、Code Review、验证、合并）都在 worktree 里；已有的会话留在项目目录。改了不能改回，结束前要合并。</SheetDescription>
    <div className="space-y-3 p-4">
      {dirty ? <NoticeLine notice={{ tone: 'caution', title: '项目目录里有未提交的改动', note: '这些改动不会带到 worktree 里。', confirm: { label: '仍然改', run: () => change.mutate(true) } }} onDismiss={() => change.reset()} /> : change.error && <ApiFault error={change.error} device={master} retry="点「确认改成 worktree」" />}
      <div className="flex gap-2"><Button variant="secondary" disabled={change.isPending} onClick={onClose}>先不</Button><Button disabled={change.isPending || dirty} onClick={() => change.mutate(false)}>{change.isPending ? '正在创建…' : '确认改成 worktree'}</Button></div>
    </div>
  </SheetContent></Sheet>;
}
