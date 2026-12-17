import { SWITCH_EXECUTION_NOTE } from '@/lib/main-branch.ts';
import { mainBusyNotice } from '@/features/queue/main-busy.ts';
import { useIssueHref } from '@/features/workbench/workbench-context.ts';
import type { ExecutePlanInput } from '@/lib/api/types.ts';
import { useClaudeBlocked } from '@/app/claude-guard.ts';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAgentPresets, useFollowUpAgentSettings, useIssue, useProject } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { type Notice, NoticeLine } from '@/components/desk-notice.tsx';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { presetOf } from '@/lib/agent-picker.ts';
import type { AgentSelection, Issue, IssueItemVersion } from '@/lib/api/types.ts';
import { selectionRequest } from '@/lib/claude-provider.ts';
import { ApiError } from '@/lib/api/client.ts';
import { defaultSessionSelection } from '@/lib/new-session.ts';
import { isNotPending } from '@/lib/plan-review.ts';
import { selectionProblem } from '@/lib/selection-problem.ts';
import { useAgentDirectory } from './AgentSelector.tsx';
import { BehindCaution } from '@/features/worktree/BehindNotice.tsx';

/** `onExecuted` is told once the plan was executed, before the dialog closes (the Workbench then leaves its review). */
export function ExecutePlanDialog({
  issueId,
  version,
  onClose,
  onExecuted,
}: {
  issueId: string;
  version: IssueItemVersion;
  onClose: () => void;
  onExecuted?: () => void;
}) {
  const issue = useIssue(issueId);
  const [pending, setPending] = useState(false);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>执行 Plan · V{version.version}</SheetTitle>
        </SheetHeader>
        <SheetDescription className="px-4">
          结束规划，清空上下文，以最大权限开始。选择只影响本次执行，不修改 Issue 默认值。
        </SheetDescription>
        {issue.data ? (
          <Selection
            issue={issue.data}
            version={version}
            onClose={onClose}
            onPending={setPending}
            onExecuted={onExecuted}
          />
        ) : (
          <div className="p-4">{issue.error ? <ApiFault error={issue.error} /> : '正在读取规划会话…'}</div>
        )}
      </SheetContent>
    </Sheet>
  );
}

type SelectionProps = {
  issue: Issue;
  version: IssueItemVersion;
  onClose: () => void;
  onPending: (pending: boolean) => void;
  onExecuted?: () => void;
};

function Selection({ issue, version, onClose, onPending, onExecuted }: SelectionProps) {
  const directory = useAgentDirectory(issue.projectId, useProject(issue.projectId).data?.deviceId);
  // The issue's execute row (执行的配置), not its initial session's, as it runs on the device: once the
  // prompts page's defaults and the device's models are read. A started issue can change it; this dialog changes only this execution.
  const defaults = useFollowUpAgentSettings();
  const followUpDefaults = defaults.data;
  const entries = directory.data;
  const [value, setValue] = useState<AgentSelection | null>(() =>
    followUpDefaults && entries ? defaultSessionSelection(issue, followUpDefaults, entries) : null,
  );
  useEffect(() => {
    if (followUpDefaults && entries)
      setValue((held) => held ?? defaultSessionSelection(issue, followUpDefaults, entries));
  }, [issue, followUpDefaults, entries]);
  const readingDefault = value === null && (defaults.isPending || (!entries && !directory.error));
  const presets = useAgentPresets();
  const selected = presetOf(presets.data?.presets ?? [], value, directory.data);
  const blocked = useClaudeBlocked(issue.projectId, value?.agent ?? 'claude');
  const problem = blocked
    ? 'Claude 已暂停，等待保护解除后手动恢复'
    : readingDefault ? '正在读取执行的配置…' : selectionProblem(directory.data, value, { device: directory.device });
  const [confirmations, setConfirmations] = useState<ExecutePlanInput>({});
  const execute = useMutation({
    onMutate: () => onPending(true),
    onSettled: () => onPending(false),
    mutationFn: async (flags: ExecutePlanInput | void) => {
      if (selected) await api.useAgentPreset(selected.id);
      return api.executePlan(issue.id, version.issueItemId, version.version, {
        ...selectionRequest(value!),
        ...confirmations,
        ...flags,
      });
    },
    onSuccess: (result) => {
      sync.storeVersion(issue.id, result.version);
      sync.storeIssue(result.issue);
      onExecuted?.();
      onClose();
    },
    onError: (error) => {
      if (isNotPending(error)) sync.refreshIssueItems(issue.id);
    },
  });
  const busy = execute.isPending;
  const change = (next: AgentSelection | null) => {
    setValue(next);
    setConfirmations({});
    execute.reset();
  };
  // An older session's plan waits for the main session (409 main_session_busy): not a fault, nothing
  // was stopped, and there is no interrupt to offer: the user stops the main session first.
  const mainBusy: Notice | undefined =
    execute.error instanceof ApiError && execute.error.code === 'main_session_busy'
      ? {
          tone: 'caution',
          title: '没有执行：主会话正在工作',
          detail: execute.error.message,
          note: '先在主会话里打断它，或等它停下来，再执行这一版。plan 仍在等待。',
        }
      : undefined;
  const confirm = (flags: ExecutePlanInput) => {
    setConfirmations((previous) => ({ ...previous, ...flags }));
    execute.mutate(flags);
  };
  // Others hold the main branch (kb/docs/web/workbench.md「主分支」): 排队 first, then a worktree, then running alongside.
  const issueHref = useIssueHref();
  const branchBusy = mainBusyNotice(
    execute.error,
    [
      { label: '排队', run: () => confirm({ queue: true }) },
      {
        label: '改成 worktree 执行',
        secondary: true,
        run: () => confirm({ switchToWorktree: true }),
      },
      { label: '仍然执行', secondary: true, run: () => confirm({ acknowledgeMainBusy: true }) },
    ],
    `排队：前面的 Issue 结束、验证通过或释放后自动执行，plan 和你选的配置都保留。改成 worktree：${SWITCH_EXECUTION_NOTE}。`,
    issueHref,
  );
  return (
    <div className="flex min-h-0 flex-col">
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">
        <BehindCaution issue={issue} />
        {readingDefault ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Agent 配置</p>
            <p role="status" className="text-[0.8125rem] text-muted-foreground">
              正在读取执行的配置…
            </p>
          </div>
        ) : (
          <AgentPicker label="Agent 配置" directory={directory} value={value} onChange={change} disabled={busy} />
        )}
        {defaults.error && value === null && (
          <ApiFault error={defaults.error} title="读不到执行的配置，先自己选 Agent">
            <Button variant="secondary" onClick={() => void defaults.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        )}
      </div>
      <div className="shrink-0 space-y-3 border-t border-panel-edge px-4 pt-3">
        {branchBusy && <NoticeLine notice={branchBusy} onDismiss={() => execute.reset()} />}
        {mainBusy && <NoticeLine notice={mainBusy} onDismiss={() => execute.reset()} />}
        {execute.error && !mainBusy && !branchBusy && (
          <div className="max-h-[35dvh] overflow-y-auto">
            <ApiFault error={execute.error} title="没有执行">
              {!isNotPending(execute.error) && <p>plan 仍在等待，可以稍后重试。</p>}
            </ApiFault>
          </div>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button
            type="button"
            className="min-h-11 flex-1 whitespace-normal"
            disabled={busy || Boolean(directory.error) || Boolean(problem)}
            onClick={() => execute.mutate()}
          >
            {execute.isPending
                ? '执行中…'
                : '确认执行：结束规划，清空上下文，以最大权限开始'}
          </Button>
        </div>
      </div>
    </div>
  );
}
