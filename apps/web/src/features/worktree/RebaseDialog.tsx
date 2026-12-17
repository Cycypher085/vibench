import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useClaudeBlocked } from '@/app/claude-guard.ts';
import { api } from '@/app/runtime.ts';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { SessionPromptField } from '@/features/prompt-text/index.tsx';
import { DialogPromptStatus, useDialogPrompt } from '@/features/prompt-text/dialog-prompt.tsx';
import { useAgentDirectory } from '@/features/session/AgentSelector.tsx';
import { startedInDialog } from '@/features/session/start-dialog.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { AgentSelection, Issue, IssueWorktree, RebasePreview } from '@/lib/api/types.ts';
import { selectionRequest } from '@/lib/claude-provider.ts';
import { selectionProblem } from '@/lib/selection-problem.ts';
import { agentWorking } from '@/lib/session-state.ts';
import { worktreeOf } from '@/lib/worktree.ts';

/**
 * Rebase (Issue #77): the target branch, the rebase session's agent, model and effort (as the
 * server works them out with the preview, the merge row's order: the issue's merge row, the prompts
 * page's default, the execution row; changed here for this rebase only), and the rebase prompt
 * exactly as it will be sent. Confirmed, the current session stops and a rebase session starts in
 * the worktree; while the current one works the button says it interrupts first, and so does a 409
 * issue_busy from a page that did not know. A plan waiting for review stays executable. A rebase
 * stays in the worktree: it does not take the project directory, so there is no queue. A 2xx made
 * the session, though its start may have failed: the dialog closes, as 合并's does (start-dialog.ts).
 */
export function RebaseDialog({ issue, onClose }: { issue: Issue; onClose: () => void }) {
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
          <SheetTitle>Rebase 到 {worktree?.target ?? '目标分支'}</SheetTitle>
        </SheetHeader>
        <SheetDescription className="px-4">
          停下当前会话，在 worktree 里新开一条 rebase 会话，第一条消息是下面的 rebase 提示词。rebase 只动
          worktree，不占项目目录。
          {issue.run.session?.waitingForUser === 'plan' ? '等你审阅的 plan 留着，rebase 之后照样能执行。' : ''}
        </SheetDescription>
        {worktree ? (
          <LoadPreview issue={issue} worktree={worktree} onClose={onClose} onPending={setPending} />
        ) : (
          <div className="p-4">这个 Issue 没有 worktree，不能 rebase。</div>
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
  // Read once each opening: what is sent is rendered again by the server, from the same prompt.
  const preview = useQuery({
    queryKey: ['rebase-preview', props.issue.id, instance],
    queryFn: () => api.rebasePreview(props.issue.id),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (!preview.data) {
    return (
      <div className="space-y-3 p-4">
        {preview.error ? (
          <ApiFault error={preview.error} title="读不到 rebase 提示词">
            <Button variant="secondary" onClick={() => void preview.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        ) : (
          <p role="status" className="text-[0.8125rem] text-muted-foreground">
            正在读取 rebase 提示词…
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

function Selection({ issue, worktree, onClose, onPending, preview }: Props & { preview: RebasePreview }) {
  const [value, setValue] = useState<AgentSelection | null>({
    ...preview.selection,
    effort: preview.selection.effort ?? null,
  });
  // The rebase runs where the worktree is, on the master: its agents and models.
  const directory = useAgentDirectory(issue.projectId, worktree.deviceId);
  const blocked = useClaudeBlocked(issue.projectId, value?.agent ?? 'claude');
  const problem = blocked
    ? 'Claude 已暂停，等待保护解除后手动恢复'
    : selectionProblem(directory.data, value, { device: directory.device });
  // The page knew claude was at work, or the server said so (409 issue_busy): confirming interrupts it.
  const [busyAnswered, setBusyAnswered] = useState(false);
  const interrupting = agentWorking(issue) || busyAnswered;
  // What the user made of the prompt for this rebase only; unchanged, the server renders it again as it starts.
  const prompt = useDialogPrompt(preview, '没有改动：按提示词页的 rebase 提示词发送。');
  const rebase = useMutation({
    onMutate: () => onPending(true),
    onSettled: () => onPending(false),
    mutationFn: () =>
      api.rebaseIssue(issue.id, {
        ...selectionRequest(value!),
        ...(interrupting && { interrupt: true }),
        ...prompt.prompt,
      }),
    onSuccess: (result) => startedInDialog(result, { onClose }),
    onError: (error) => {
      if (busyRefusal(error)) setBusyAnswered(true);
    },
  });
  const ready = !problem && !directory.error && !prompt.blank;
  const behind = worktree.observation?.behind;

  return (
    <div className="flex min-h-0 flex-col">
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">
        <div>
          <p className="text-sm font-semibold">目标分支</p>
          <p className="mt-1 text-[0.9375rem]">
            <code className="font-mono text-xs">{worktree.branch}</code>
            <span className="text-muted-foreground"> rebase 到 </span>
            <code className="font-mono text-xs font-bold">{preview.target}</code>
          </p>
          {behind ? (
            <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
              上次查看时落后 {behind} 个提交。
            </p>
          ) : null}
        </div>
        <AgentPicker
          label="Agent 配置"
          directory={directory}
          value={value}
          onChange={setValue}
          disabled={rebase.isPending}
        />
        <div>
          <p className="text-sm font-semibold">rebase 提示词</p>
          <p className="mt-1 mb-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
            发给 rebase 会话的第一条消息，可以只为这一次修改；要改以后每一次的，去「提示词」页。
          </p>
          <SessionPromptField
            label="rebase 提示词"
            value={prompt.draft}
            onChange={prompt.setDraft}
            variables={preview.variables}
            readOnly={rebase.isPending}
            invalid={prompt.blank}
          />
        </div>
      </div>
      <div className="shrink-0 space-y-3 border-t border-panel-edge px-4 pt-3">
        <DialogPromptStatus prompt={prompt} disabled={rebase.isPending} />
        {interrupting && (
          <CautionBox>
            <p className="font-bold">Agent 正在工作</p>
            <p className="mt-0.5">rebase 会先打断它，再停掉这条会话，然后开始 rebase。</p>
          </CautionBox>
        )}
        {rebase.error && !busyRefusal(rebase.error) && (
          <div className="max-h-[35dvh] overflow-y-auto">
            <ApiFault
              error={rebase.error}
              title="没有开始 rebase"
              device={directory.device}
              retry="点「开始 rebase」"
            />
          </div>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={rebase.isPending}>
            取消
          </Button>
          <Button
            type="button"
            className="min-h-11 flex-1 whitespace-normal"
            disabled={rebase.isPending || !ready}
            onClick={() => rebase.mutate()}
          >
            {rebase.isPending ? '正在开始 rebase…' : interrupting ? '打断并 rebase' : '开始 rebase'}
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
