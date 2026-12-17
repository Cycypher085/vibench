import { useId, useState } from 'react';
import { v1 } from '@/app/paths.ts';
import { useClaudeRuntimeSettings } from '@/app/queries.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { AgentDirectory } from '@/features/agents/AgentPicker.tsx';
import { selectionProblem } from '@/lib/selection-problem.ts';
import type { AgentEntry, AgentSelection, ClaudeRuntimeOverride, FollowUpAgentSettings } from '@/lib/api/types.ts';
import { claudeRuntimeSummary, overrideItems } from '@/lib/claude-runtime.ts';
import { type FollowUpForm, rowsToCheck } from '@/lib/follow-ups.ts';
import { GroupHeading, NewTabLink, Note } from './agents-parts.tsx';
import { ClaudeRuntimeOverrideDialog } from './ClaudeRuntimeOverrideDialog.tsx';
import { FollowUpList } from './FollowUpList.tsx';
import { InitialSession, type InitialSource } from './InitialSession.tsx';

/**
 * Agents (session-kinds spec A「Agents 区块的布局」): three groups. 初始会话, the issue's first
 * session, its kind and configuration (`InitialSession`; a started issue's read only); 后续会话, the
 * four rows of the sessions after it, each ticked or not, each on its own agent or following the
 * prompts page (`FollowUpList`); 运行方式, how each agent runs, Claude's alone so far
 * (`ClaudeRuntimeGroup`). Each choice says why it cannot run on the device (`directory`, where the
 * issue's sessions run); the form gathers them to hold back a start (`sessionAgentsProblem`). New
 * issue, draft and a started issue's settings share it.
 */
export function SessionAgents({
  directory,
  initial,
  form,
  onForm,
  worktree,
  override,
  onOverride,
  disabled = false,
}: {
  directory: AgentDirectory;
  /** The initial session to choose (`editing`), or a started issue's, read only (`started`). */
  initial: InitialSource;
  form: FollowUpForm;
  onForm: (form: FollowUpForm) => void;
  /** The issue works in a worktree of its own: its work is merged back, the merge row is ticked. */
  worktree: boolean;
  /** The issue's changes to the account's Claude runtime; null follows the Agents page. */
  override: ClaudeRuntimeOverride | null;
  onOverride: (override: ClaudeRuntimeOverride | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4">
      <div className="space-y-1">
        <h2 id={`${id}-title`} className="text-sm font-semibold">
          Agents
        </h2>
        <Note>这个 Issue 开哪些会话、各用哪个 Agent，以及每种 Agent 怎么运行。</Note>
      </div>
      <InitialSession directory={directory} disabled={disabled} {...initial} />
      <FollowUpList directory={directory} form={form} onForm={onForm} worktree={worktree} disabled={disabled} />
      <section aria-labelledby={`${id}-runtime`} className="space-y-3">
        <GroupHeading
          id={`${id}-runtime`}
          title="运行方式"
          link={<NewTabLink to={v1.agents()}>Agents 页</NewTabLink>}
        />
        <Note>每种 Agent 分开设置，默认跟随 Agents 页，在这里改只影响这个 Issue。</Note>
        <ClaudeRuntimeGroup override={override} onOverride={onOverride} disabled={disabled} />
      </section>
    </section>
  );
}

/**
 * 运行方式's Claude group, Claude 运行方式 (plan PRD 3): what the issue's Claude sessions run with,
 * whichever group they come from (a Codex initial session too: a later session may run on
 * Claude), merging and added sessions as well. 跟随 Agents 页 with what that is now, or 已改 N 项
 * and which; 调整 opens the panel. Only the items that differ from the account count, as the
 * server keeps them. Codex sessions are not touched: theirs would be a group of its own.
 */
function ClaudeRuntimeGroup({
  override,
  onOverride,
  disabled,
}: {
  override: ClaudeRuntimeOverride | null;
  onOverride: (override: ClaudeRuntimeOverride | null) => void;
  disabled: boolean;
}) {
  const id = useId();
  const settings = useClaudeRuntimeSettings();
  const [adjusting, setAdjusting] = useState(false);
  const account = settings.data?.settings;
  const changed = account ? overrideItems(account, override) : [];
  return (
    <div data-claude-runtime className="min-w-0 space-y-2">
      <h4 id={`${id}-label`} className="text-sm font-semibold">
        Claude
      </h4>
      <div className="flex min-w-0 gap-2">
        <p
          id={`${id}-state`}
          className="flex min-h-11 min-w-0 flex-1 items-center rounded-md border border-input bg-card px-3 text-base text-card-foreground"
        >
          {!account
            ? settings.error
              ? '读不到 Agents 页的设置'
              : '正在读取…'
            : changed.length
              ? `已改 ${changed.length} 项`
              : '跟随 Agents 页'}
        </p>
        <Button
          type="button"
          variant="secondary"
          className="h-11 shrink-0"
          aria-describedby={`${id}-label ${id}-state`}
          disabled={disabled || !account}
          onClick={() => setAdjusting(true)}
        >
          调整
        </Button>
      </div>
      {account && (
        <p className="text-[0.8125rem] text-muted-foreground">
          {changed.length ? changed.join('、') : `当前：${claudeRuntimeSummary(account)}`}
        </p>
      )}
      {settings.error && (
        <ApiFault error={settings.error} title="读不到 Agents 页的设置：先不能调整，保存时 Server 照常检查">
          <Button type="button" variant="secondary" onClick={() => void settings.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      )}
      <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        这个 Issue 里的 Claude 会话都按它运行，合并、新建的会话也是。
      </p>
      {adjusting && account && (
        <ClaudeRuntimeOverrideDialog
          account={account}
          override={override}
          onClose={() => setAdjusting(false)}
          onPick={(next) => {
            setAdjusting(false);
            onOverride(next);
          }}
        />
      )}
    </div>
  );
}

/**
 * Why the rows cannot start on the device, the first row's that cannot, named (初始会话：…): the
 * initial session's configuration (`initial`, in plan mode when it plans; null for a started issue,
 * whose initial session has run), the execute row always, a ticked row on what it runs (following,
 * once the prompts page's defaults are read), the merge row for a worktree issue. undefined when
 * every row can, and while the device's model directory is read. device: the device's name.
 */
export function sessionAgentsProblem(
  entries: AgentEntry[] | undefined,
  initial: AgentSelection | null,
  form: FollowUpForm,
  defaults: FollowUpAgentSettings | undefined,
  worktree: boolean,
  planMode = false,
  device?: string,
): string | undefined {
  if (!entries) return undefined;
  const rows = rowsToCheck(form, defaults, {
    worktree,
    ...(initial && { initial: { selection: initial, planMode } }),
    entries,
  });
  for (const { row, selection, planMode: planning } of rows) {
    const problem = selectionProblem(entries, selection, { planMode: planning, device });
    if (problem) return `${row}：${problem}`;
  }
  return undefined;
}
