import { useMutation } from '@tanstack/react-query';
import { cn } from 'cn';
import { Check, Copy, GitBranch, GitMerge, Hammer, RefreshCw, Terminal, Trash2, TriangleAlert } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useDevices, useProject } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { NoticeLine, noticeOf, type Notice } from '@/components/desk-notice.tsx';
import { RebaseButton, RebaseOutcome, type Rebase } from '@/features/worktree/RebaseButton.tsx';
import { WorktreeLines } from '@/features/worktree/WorktreeDetail.tsx';
import { CautionBox, FaultBox, Plate, type PlateTone } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { agentWorking } from '@/lib/session-state.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { Issue, IssueWorktree, WorktreeProblem } from '@/lib/api/types.ts';
import { COPY_FAILED, copyText } from '@/lib/copy-text.ts';
import { privacyFault } from '@/lib/device-error.ts';
import { formatWhen } from '@/lib/format.ts';
import {
  changesText,
  commitLines,
  mergeText,
  recycledBranchText,
  restoreCommand,
  terminalCommand,
  worktreeActions,
  worktreeFault,
  worktreeOf,
  worktreeStateLabel,
  type WorktreeFault,
} from '@/lib/worktree.ts';

const STATE_TONE: Record<string, PlateTone> = {
  active: 'ink',
  recycling: 'ink',
  recycled: 'faint',
  missing: 'red',
  recycle_failed: 'red',
};

/** Not faults: nothing happened, and trying again later is all there is to do (worktree_busy: the agent works, rebuild once it stops). */
const CAUTIONS = new Set(['dispatcher_offline', 'issue_lifecycle_busy', 'worktree_busy']);

/**
 * A worktree issue's worktree (worktree PRD「worktree 的显示」), above the issue's details: its
 * branches and directory, how the branch stands against the target, what is uncommitted, whether
 * merging would conflict, and when git was asked. The device offline, the last answer stays and says
 * so. Its actions follow the state: 刷新 (重新检查 while the directory is missing), 合并 (the dialog is
 * the page's: `onMerge`), 快进到 <target> or Rebase while the branch is behind (`rebase`, the page's too:
 * its notice on top does the same), 复制终端命令, 重建 when vibench removed the directory and has not made it again
 * (gone otherwise, it is the user's to put back: KI-118), 回收 or 强制回收 when recycling failed. While
 * the directory is missing the issue column shows the card in place of 待你处理. Main-branch issues have none.
 * `bare`: only what is under the card's heading, for a frame that has its own heading and carries
 * the state plate (`WorktreeStatePlate`): the Workbench's issue column, the actions still at the
 * bottom of what is shown. No page shows the card without `bare` now.
 */
export function WorktreeCard({
  issue,
  onMerge,
  rebase,
  bare = false,
}: {
  issue: Issue;
  onMerge: () => void;
  rebase: Rebase;
  bare?: boolean;
}) {
  if (issue.run.workspace !== 'worktree') return null;
  const worktree = worktreeOf(issue);
  if (!worktree) return <Unmade issue={issue} bare={bare} />;
  return <Made issue={issue} worktree={worktree} onMerge={onMerge} rebase={rebase} bare={bare} />;
}

/** The worktree's state as a plate: 使用中, 目录丢失…, 未创建 before there is one. */
export function WorktreeStatePlate({ issue }: { issue: Issue }) {
  return <StatePlate state={worktreeOf(issue)?.state ?? UNMADE} />;
}

function StatePlate({ state }: { state: string }) {
  const unmade = state === UNMADE;
  return (
    <Plate tone={unmade ? 'faint' : (STATE_TONE[state] ?? 'unknown')}>
      {unmade ? '未创建' : worktreeStateLabel(state)}
    </Plate>
  );
}

function Frame({ state, bare, children }: { state: string; bare: boolean; children: ReactNode }) {
  if (bare) return children;
  return (
    <section aria-label="worktree" className="rounded-lg border border-panel-edge bg-card">
      <header className="flex items-center gap-2 px-4 py-2.5">
        <GitBranch aria-hidden className="size-4 text-muted-foreground" />
        <h3 className="flex-1 text-sm font-bold">worktree</h3>
        <StatePlate state={state} />
      </header>
      {children}
    </section>
  );
}

/** Not a state of the server's: the issue has no worktree yet. */
const UNMADE = 'unmade';

/** A worktree issue that has none yet: a draft, or one started before vibench made worktrees. */
function Unmade({ issue, bare }: { issue: Issue; bare: boolean }) {
  return (
    <Frame state={UNMADE} bare={bare}>
      <p
        className={cn(
          'py-2.5 text-[0.8125rem] leading-relaxed text-muted-foreground',
          !bare && 'border-t border-rule px-4',
        )}
      >
        {issue.run.status === 'draft'
          ? `启动时在主设备上创建 worktree 和任务分支 ${issue.run.taskBranch}，任务在其中运行，项目目录不受影响。`
          : '这个 Issue 在 Vibench 建 worktree 之前就启动了，没有 worktree，它的会话在项目目录里运行。'}
      </p>
    </Frame>
  );
}

function Made({
  issue,
  worktree,
  onMerge,
  rebase,
  bare,
}: {
  issue: Issue;
  worktree: IssueWorktree;
  onMerge: () => void;
  rebase: Rebase;
  bare: boolean;
}) {
  const devices = useDevices();
  const master = devices.data?.find((device) => device.id === worktree.deviceId);
  // Until the list is read the device counts as online: the server says so when it is not.
  const offline = master !== undefined && !master.online;
  const actions = worktreeActions(issue);
  const fault = worktreeFault(issue);
  const refreshLabel = fault ? { idle: '重新检查', busy: '检查中…' } : { idle: '刷新', busy: '刷新中…' };
  // The server will not rebuild under an agent at work (409 worktree_busy): say so before it is pressed.
  const working = agentWorking(issue);
  const [notice, setNotice] = useState<Notice>();
  const [forcing, setForcing] = useState(false);
  // Rebuilding and recycling are queued: the answer is the issue as it was, the result comes by push.
  const [queued, setQueued] = useState<{ what: '重建' | '回收'; from: string }>();
  const failed = (title: string) => (error: unknown) => {
    const held = noticeOf(title, error, master?.name);
    setNotice(error instanceof ApiError && CAUTIONS.has(error.code) ? { ...held, tone: 'caution' } : held);
  };
  const stored = (next: Issue) => {
    sync.storeIssue(next);
  };
  const queue = (what: '重建' | '回收') => (next: Issue) => {
    stored(next);
    setQueued({ what, from: snapshot(next.run.worktree) });
  };

  const refresh = useMutation({
    mutationFn: () => api.refreshWorktree(issue.id),
    onMutate: () => setNotice(undefined),
    onSuccess: (next: Issue) => {
      stored(next);
      if (worktreeFault(next) === 'gone') setNotice({ tone: 'caution', title: '还是没有找到目录' });
    },
    onError: failed('没有刷新'),
  });
  const rebuild = useMutation({
    mutationFn: () => api.rebuildWorktree(issue.id),
    onMutate: () => setNotice(undefined),
    onSuccess: queue('重建'),
    onError: failed('没有重建'),
  });
  const recycle = useMutation({
    mutationFn: (force: boolean) => api.recycleWorktree(issue.id, force ? { force: true } : {}),
    onMutate: () => {
      setNotice(undefined);
      setForcing(false);
    },
    onSuccess: queue('回收'),
    onError: failed('没有回收'),
  });
  const pending = refresh.isPending || rebuild.isPending || recycle.isPending;
  const waiting = queued !== undefined && queued.from === snapshot(worktree);
  const acting = actions.merge || actions.rebuild || actions.refresh || actions.copy || actions.recycle !== undefined;
  const footer =
    acting ||
    waiting ||
    forcing ||
    notice !== undefined ||
    rebase.outcome !== undefined ||
    worktree.problem !== null ||
    hasStateNote(worktree);

  return (
    <Frame state={worktree.state} bare={bare}>
      <dl
        className={cn(
          'grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 text-[0.9375rem]',
          !bare && 'border-t border-rule px-4 py-1',
        )}
      >
        {worktree.state === 'recycled' ? (
          <Recycled worktree={worktree} />
        ) : (
          <InUse worktree={worktree} offline={offline} />
        )}
      </dl>
      {footer && (
        <div className={cn('space-y-3 border-t border-rule py-3', !bare && 'px-4')}>
          <StateNote issue={issue} worktree={worktree} fault={fault} />
          {worktree.problem && (
            <ProblemBox problem={worktree.problem} device={master?.name} retry={retryOf(worktree.problem.action, refreshLabel.idle)} />
          )}
          {waiting && (
            <p role="status" className="text-[0.8125rem] text-muted-foreground">
              已开始{queued.what}，完成后这里会更新。
            </p>
          )}
          {actions.rebuild && working && (
            <p className="text-[0.8125rem] text-muted-foreground">Agent 正在工作，等它停下来再重建。</p>
          )}
          {actions.rebase && rebase.block && !offline && (
            <p className="text-[0.8125rem] text-muted-foreground">{rebase.block}</p>
          )}
          {notice && <NoticeLine notice={notice} onDismiss={() => setNotice(undefined)} />}
          <RebaseOutcome rebase={rebase} />
          {forcing && (
            <div role="alertdialog" aria-label="确认强制回收">
              <CautionBox>
                <p className="font-bold">强制回收会丢弃未提交的改动</p>
                <p className="mt-0.5">
                  worktree 里{worktree.observation?.dirty ? ` ${worktree.observation.dirty} 处` : ''}
                  未提交的改动会随目录一起删除，找不回来。已经提交到任务分支上的不受影响，tmp/ 照常复制到项目目录。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button onClick={() => recycle.mutate(true)} disabled={pending}>
                    确认强制回收
                  </Button>
                  <Button variant="ghost" onClick={() => setForcing(false)} disabled={pending}>
                    先不
                  </Button>
                </div>
              </CautionBox>
            </div>
          )}
          {acting && (
            <Actions>
              {actions.merge && (
                <Button size="sm" onClick={onMerge} disabled={offline}>
                  <GitMerge />
                  合并
                </Button>
              )}
              {actions.rebase && <RebaseButton rebase={rebase} size="sm" />}
              {actions.rebuild && (
                <Button size="sm" onClick={() => rebuild.mutate()} disabled={pending || offline || waiting || working}>
                  <Hammer />
                  {rebuild.isPending ? '重建中…' : '重建'}
                </Button>
              )}
              {actions.recycle === 'recycle' && (
                <Button size="sm" onClick={() => recycle.mutate(false)} disabled={pending || offline || waiting}>
                  <Trash2 />
                  {recycle.isPending ? '回收中…' : '回收'}
                </Button>
              )}
              {actions.recycle === 'force' && !forcing && (
                <Button size="sm" onClick={() => setForcing(true)} disabled={pending || offline || waiting}>
                  <Trash2 />
                  {recycle.isPending ? '回收中…' : '强制回收'}
                </Button>
              )}
              {actions.refresh && (
                <Button size="sm" variant="secondary" onClick={() => refresh.mutate()} disabled={pending || offline}>
                  <RefreshCw />
                  {refresh.isPending ? refreshLabel.busy : refreshLabel.idle}
                </Button>
              )}
              {actions.copy && <CopyButton text={terminalCommand(worktree.path)} label="终端命令" />}
            </Actions>
          )}
        </div>
      )}
    </Frame>
  );
}

/** What changes once a queued rebuild or recycling is done: its state, its problem, when it was removed. */
function snapshot(worktree: IssueWorktree | null): string {
  return JSON.stringify([worktree?.state, worktree?.problem?.at ?? null, worktree?.recycledAt ?? null]);
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

function hasStateNote(worktree: IssueWorktree): boolean {
  return worktree.state === 'missing' || worktree.state === 'recycling';
}

/** What the state asks of the user, when it asks something. */
function StateNote({ issue, worktree, fault }: { issue: Issue; worktree: IssueWorktree; fault?: WorktreeFault }) {
  switch (worktree.state) {
    case 'missing':
      return fault === 'gone' ? (
        <GoneNote issue={issue} worktree={worktree} />
      ) : (
        <p className="text-[0.875rem] leading-relaxed">
          重新打开后 worktree 还没建回来，这期间会话不能继续。Vibench 在原路径重建它，没建成时点重建再试一次：任务分支还在就接着用它，不在了就从{' '}
          <code className="font-mono text-xs">{worktree.target}</code> 重新建。
        </p>
      );
    case 'recycling':
      return (
        <p className="text-[0.8125rem] text-muted-foreground">
          执行已经结束。回收时先把 tmp/ 复制到项目目录，再删除 worktree 的目录。
        </p>
      );
    default:
      return null;
  }
}

/**
 * A directory gone by other hands than vibench's (KI-118): the user puts it back, vibench does not
 * make it again; with the task branch there, the command that makes it again at its path.
 */
function GoneNote({ issue, worktree }: { issue: Issue; worktree: IssueWorktree }) {
  const project = useProject(issue.projectId).data;
  const command = project && restoreCommand(project.path, worktree);
  return (
    <div className="space-y-2 text-[0.875rem] leading-relaxed">
      <p>
        Vibench 不会自己重建这个目录，这期间会话不能继续。能找回来就放回原来的路径；找不回来，可以在终端里用 git
        重新建出来，没有提交的改动找不回来。处理好后点「重新检查」。这个 Issue 不要了，可以直接取消。
      </p>
      {command && (
        <div>
          <p className="text-[0.8125rem] text-muted-foreground">任务分支还在，在终端里运行这条命令就能建回来：</p>
          <Copyable text={command} label="命令" />
        </div>
      )}
      {worktree.observation?.branchExists === false && (
        <p className="text-[0.8125rem] text-muted-foreground">任务分支 {worktree.branch} 也不在了。</p>
      )}
    </div>
  );
}

const PROBLEM_TITLE: Record<string, string> = { observe: '查看失败', recycle: '回收失败', rebuild: '重建失败' };

/** How the user tries the failed action again on the card, said after 再: its button. */
function retryOf(action: string, refresh: string): string {
  return action === 'rebuild' ? '点「重建」' : action === 'recycle' ? '点「回收」' : `点「${refresh}」`;
}

/**
 * The last look, recycling or rebuilding that failed: the server's words and the raw error. One
 * macOS privacy held on the master (privacy_*) says which device, what to do (`retry`) and the
 * locations, as the editing page does.
 */
function ProblemBox({ problem, device, retry }: { problem: WorktreeProblem; device: string | undefined; retry: string }) {
  const title = PROBLEM_TITLE[problem.action] ?? `${problem.action} 失败`;
  const privacy = privacyFault(problem, device, retry);
  return (
    <FaultBox
      title={`${title}：${privacy?.title ?? problem.message}`}
      code={problem.code}
      detail={privacy ? privacy.detail : problem.detail}
    >
      {privacy && <p className="w-full text-sm leading-relaxed">{privacy.hint}</p>}
      <p className="w-full text-[0.8125rem]">
        于{' '}
        <time className="font-mono text-xs tabular" dateTime={problem.at}>
          {formatWhen(problem.at)}
        </time>
      </p>
    </FaultBox>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="border-b border-rule py-2.5 text-xs font-bold text-muted-foreground last-of-type:border-b-0">
        {label}
      </dt>
      <dd className="min-w-0 border-b border-rule py-2 last-of-type:border-b-0">{children}</dd>
    </>
  );
}

function Mono({ children }: { children: ReactNode }) {
  return <code className="font-mono text-xs leading-relaxed wrap-anywhere">{children}</code>;
}

/** The worktree as it is used: where, and what git said the last time. */
function InUse({ worktree, offline }: { worktree: IssueWorktree; offline: boolean }) {
  const seen = worktree.observation;
  return (
    <>
      <Fact label="任务分支">
        <Copyable text={worktree.branch} label="任务分支" />
      </Fact>
      <Fact label="目标分支">
        <Mono>{worktree.target}</Mono>
      </Fact>
      <Fact label="工作目录">
        <Copyable text={worktree.path} label="工作目录" />
      </Fact>
      <Fact label="提交">
        <WorktreeLines lines={commitLines(worktree)} />
      </Fact>
      {seen && (
        <>
          <Fact label="改动">{changesText(seen)}</Fact>
          <Fact label="合并">
            <span className={cn(seen.wouldConflict && !seen.integrated && 'font-bold text-caution-ink')}>
              {mergeText(worktree)}
            </span>
          </Fact>
          {seen.head && (
            <Fact label="最后提交">
              <p className="leading-snug wrap-anywhere">{seen.head.subject}</p>
              <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                <span className="font-mono text-xs" title={seen.head.commit}>
                  {seen.head.commit.slice(0, 7)}
                </span>
                {' · 提交于 '}
                <time className="font-mono text-xs tabular" dateTime={seen.head.committedAt}>
                  {formatWhen(seen.head.committedAt)}
                </time>
              </p>
            </Fact>
          )}
        </>
      )}
      <Fact label="查看">
        {seen ? (
          <time className="font-mono text-xs tabular" dateTime={seen.checkedAt}>
            {formatWhen(seen.checkedAt)}
          </time>
        ) : (
          <span className="text-muted-foreground">还没有查看过</span>
        )}
        {offline && (
          <p className="mt-0.5 flex items-start gap-1.5 text-[0.8125rem] text-caution-ink">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            主设备离线，这是上一次查看的结果
          </p>
        )}
      </Fact>
    </>
  );
}

/** Recycled after the issue ended: what became of the branch and of tmp/. */
function Recycled({ worktree }: { worktree: IssueWorktree }) {
  return (
    <>
      <Fact label="任务分支">
        {worktree.branchDeleted ? <Mono>{worktree.branch}</Mono> : <Copyable text={worktree.branch} label="任务分支" />}
        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{recycledBranchText(worktree)}</p>
      </Fact>
      <Fact label="目标分支">
        <Mono>{worktree.target}</Mono>
      </Fact>
      <Fact label="工作目录">
        <Mono>{worktree.path}</Mono>
        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">已删除</p>
      </Fact>
      <Fact label="tmp/">
        {worktree.preservedPath ? (
          <>
            <Copyable text={worktree.preservedPath} label="tmp/ 的位置" />
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">worktree 的 tmp/ 复制到了这里</p>
          </>
        ) : (
          <span className="text-muted-foreground">worktree 里没有 tmp/，没有要保留的</span>
        )}
      </Fact>
      {worktree.recycledAt && (
        <Fact label="回收于">
          <time className="font-mono text-xs tabular" dateTime={worktree.recycledAt}>
            {formatWhen(worktree.recycledAt)}
          </time>
        </Fact>
      )}
    </>
  );
}

/** A value to paste in a terminal, with a button that copies it. */
function Copyable({ text, label }: { text: string; label: string }) {
  return (
    <div className="flex items-start gap-1">
      {/* Level with the label: the button hangs over the row's padding instead of pushing the text down. */}
      <span className="min-w-0 flex-1 pt-0.5">
        <Mono>{text}</Mono>
      </span>
      <CopyButton text={text} label={label} icon />
    </div>
  );
}

/**
 * Copies `text`; says so for a moment. When the browser will not copy, says to select it by hand:
 * the text is on the card.
 */
function CopyButton({ text, label, icon = false }: { text: string; label: string; icon?: boolean }) {
  const [status, setStatus] = useState<'copied' | 'refused'>();
  async function copy() {
    try {
      await copyText(text);
      setStatus('copied');
      setTimeout(() => setStatus(undefined), 1500);
    } catch {
      setStatus('refused');
    }
  }
  const said =
    status === 'copied' ? `已复制${label}` : status === 'refused' ? COPY_FAILED : undefined;
  if (icon) {
    return (
      <>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="-my-1 -mr-1"
          onClick={copy}
          aria-label={`复制${label}`}
          title={said}
        >
          {status === 'copied' ? <Check /> : <Copy />}
        </Button>
        {said && (
          <span role="status" className="sr-only">
            {said}
          </span>
        )}
      </>
    );
  }
  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={copy}>
        {status === 'copied' ? <Check /> : <Terminal />}
        {status === 'copied' ? '已复制' : `复制${label}`}
      </Button>
      {status === 'refused' && (
        <span role="status" className="w-full text-[0.8125rem] text-muted-foreground">
          {said}：<Mono>{text}</Mono>
        </span>
      )}
    </>
  );
}
