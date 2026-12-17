import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useClaudeBlocked } from '@/app/claude-guard.ts';
import { api } from '@/app/runtime.ts';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { SessionPromptField } from '@/features/prompt-text/index.tsx';
import { DialogPromptStatus, useDialogPrompt } from '@/features/prompt-text/dialog-prompt.tsx';
import { useAgentDirectory } from '@/features/session/AgentSelector.tsx';
import { selectionProblem } from '@/lib/selection-problem.ts';
import { startedInDialog } from '@/features/session/start-dialog.ts';
import { agentWorking } from '@/lib/session-state.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { AgentSelection, Issue, IssueWorktree, MergeIssueInput, MergePreview } from '@/lib/api/types.ts';
import { selectionRequest } from '@/lib/claude-provider.ts';
import { mainBusyNotice } from '@/features/queue/main-busy.ts';
import { useIssueHref } from '@/features/workbench/workbench-context.ts';
import { mergeOutcome } from '@/lib/workflow-state.ts';
import { worktreeOf } from '@/lib/worktree.ts';

/**
 * 合并 (worktree PRD「合并」, To Merge plan「Merge 按钮和合并弹层」): the target branch, the merge
 * session's agent, model and effort (the issue's merge row as the server works it out with the
 * preview: its own, the prompts page's default, the execution row; changed here for this merge
 * only), and the merge prompt exactly as it will be sent. Confirmed, the current session stops and a
 * merge session starts in the worktree; while the current one works the button says it interrupts
 * first, and so does a 409 issue_busy from a page that did not know. In To Merge a merge that worked
 * ends the issue; one midway (In Progress) does not. A 2xx made the merge session, though its start may
 * have failed: the dialog closes, as 新建会话's does (start-dialog.ts), and the page stays where it is.
 */
export function MergeDialog({ issue, onClose }: { issue: Issue; onClose: () => void }) {
  const [pending, setPending] = useState(false);
  const worktree = worktreeOf(issue);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>合并到 {worktree?.target ?? '目标分支'}</SheetTitle>
        </SheetHeader>
        <SheetDescription className="px-4">
          停下当前会话，在 worktree 里新开一条合并会话，第一条消息是下面的合并提示词。
          {mergeOutcome(issue)}
        </SheetDescription>
        {worktree ? (
          <LoadPreview issue={issue} worktree={worktree} onClose={onClose} onPending={setPending} />
        ) : (
          <div className="p-4">这个 Issue 没有 worktree，不能合并。</div>
        )}
      </SheetContent>
    </Sheet>
  );
}

interface Props {
  issue: Issue;
  worktree: IssueWorktree;
  onClose: () => void;
  onPending: (pending: boolean) => void;
}

function LoadPreview(props: Props) {
  const instance = useId();
  // Read once each opening: what is sent is rendered again by the server, from the same prompt, and
  // the Agent it suggests is the issue's merge row as it is now.
  const preview = useQuery({
    queryKey: ['merge-preview', props.issue.id, instance],
    queryFn: () => api.mergePreview(props.issue.id),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (!preview.data) {
    return (
      <div className="space-y-3 p-4">
        {preview.error ? (
          <ApiFault error={preview.error} title="读不到合并提示词">
            <Button variant="secondary" onClick={() => void preview.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        ) : (
          <p role="status" className="text-[0.8125rem] text-muted-foreground">
            正在读取合并提示词…
          </p>
        )}
        <Button variant="secondary" onClick={props.onClose}>
          取消
        </Button>
      </div>
    );
  }
  return <Selection {...props} preview={preview.data} />;
}

function Selection({ issue, worktree, onClose, onPending, preview }: Props & { preview: MergePreview }) {
  const [value, setValue] = useState<AgentSelection | null>({
    ...preview.selection,
    effort: preview.selection.effort ?? null,
  });
  // The merge runs where the worktree is, on the master: its agents and models.
  const directory = useAgentDirectory(issue.projectId, worktree.deviceId);
  const blocked = useClaudeBlocked(issue.projectId, value?.agent ?? 'claude');
  const problem = blocked
    ? 'Claude 已暂停，等待保护解除后手动恢复'
    : selectionProblem(directory.data, value, { device: directory.device });
  // The page knew claude was at work, or the server said so (409 issue_busy): confirming interrupts it.
  const [busyAnswered, setBusyAnswered] = useState(false);
  const interrupting = agentWorking(issue) || busyAnswered;
  // What the user made of the prompt for this merge only; unchanged, the server renders it again as it starts.
  const prompt = useDialogPrompt(preview, '没有改动：按提示词页的合并提示词发送。');
  const merge = useMutation({
    onMutate: () => onPending(true),
    onSettled: () => onPending(false),
    mutationFn: (flags: Pick<MergeIssueInput, 'queue' | 'acknowledgeMainBusy'> | void) =>
      api.mergeIssue(issue.id, {
        ...selectionRequest(value!),
        ...(interrupting && { interrupt: true }),
        ...prompt.prompt,
        ...flags,
      }),
    onSuccess: (result) => startedInDialog(result, { onClose }),
    onError: (error) => {
      if (busyRefusal(error)) setBusyAnswered(true);
    },
  });
  // The merge takes the project directory, held by others: 排队 first, or merge alongside them.
  const issueHref = useIssueHref();
  const branchBusy = mainBusyNotice(
    merge.error,
    [
      { label: '排队', run: () => merge.mutate({ queue: true }) },
      { label: '仍然合并', secondary: true, run: () => merge.mutate({ acknowledgeMainBusy: true }) },
    ],
    '合并要在项目目录里进行。排队：前面的 Issue 结束、验证通过或释放后自动开始合并，你选的配置都保留。',
    issueHref,
  );
  const ready = !problem && !directory.error && !prompt.blank;

  return (
    <div className="flex min-h-0 flex-col">
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">
        <div>
          <p className="text-sm font-semibold">目标分支</p>
          <p className="mt-1 text-[0.9375rem]">
            <code className="font-mono text-xs">{worktree.branch}</code>
            <span className="text-muted-foreground"> 并入 </span>
            <code className="font-mono text-xs font-bold">{worktree.target}</code>
          </p>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
            创建 worktree 时项目目录所在的分支，不能改。
          </p>
        </div>
        <AgentPicker
          label="Agent 配置"
          directory={directory}
          value={value}
          onChange={setValue}
          disabled={merge.isPending}
        />
        <div>
          <p className="text-sm font-semibold">合并提示词</p>
          <p className="mt-1 mb-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
            发给合并会话的第一条消息，可以只为这一次修改；要改以后每一次的，去「提示词」页。
          </p>
          <SessionPromptField
            label="合并提示词"
            value={prompt.draft}
            onChange={prompt.setDraft}
            variables={preview.variables}
            readOnly={merge.isPending}
            invalid={prompt.blank}
          />
        </div>
      </div>
      <div className="shrink-0 space-y-3 border-t border-panel-edge px-4 pt-3">
        <DialogPromptStatus prompt={prompt} disabled={merge.isPending} />
        {interrupting && (
          <CautionBox>
            <p className="font-bold">Agent 正在工作</p>
            <p className="mt-0.5">合并会先打断它，再停掉这条会话，然后开始合并。</p>
          </CautionBox>
        )}
        {branchBusy && <NoticeLine notice={branchBusy} onDismiss={() => merge.reset()} />}
        {merge.error && !busyRefusal(merge.error) && !branchBusy && (
          <div className="max-h-[35dvh] overflow-y-auto">
            <ApiFault error={merge.error} title="没有开始合并" device={directory.device} retry="点「开始合并」" />
          </div>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={merge.isPending}>
            取消
          </Button>
          <Button
            type="button"
            className="min-h-11 flex-1 whitespace-normal"
            disabled={merge.isPending || !ready}
            onClick={() => merge.mutate()}
          >
            {merge.isPending ? '正在开始合并…' : interrupting ? '打断并合并' : '开始合并'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The server found claude at work: not a fault, the dialog asks to interrupt it instead. */
function busyRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'issue_busy';
}
