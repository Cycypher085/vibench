import { useDevices, useProject } from '@/app/queries.ts';
import { Button } from '@/components/ui/button';
import { canSwitchWorktree, isQueued, switchBlock } from '@/lib/main-branch.ts';
import { SwitchToWorktreeDialog } from '@/features/worktree/SwitchToWorktreeDialog.tsx';
import { IssueNumber } from '@/components/issue-number.tsx';
import { cn } from 'cn';
import { ChevronDown, ChevronRight, FileText } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useEntryState } from '@/app/entry-memory.ts';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useIssueItems, useIssues } from '@/app/queries.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { IssueStatusPlate } from '@/components/issue-state.tsx';
import { Lamp, Plate, type PlateTone, VersionMark } from '@/components/panel.tsx';
import { WorkflowStatePicker } from '@/components/workflow-state.tsx';
import { HoldBadge, QueueBadge } from '@/features/queue/QueueBadge.tsx';
import { QueueCard } from '@/features/queue/QueueCard.tsx';
import { agentLabel } from '@/features/session/AgentSelector.tsx';
import type { DeskActions } from '@/features/session/use-desk-actions.ts';
import { AttachmentTiles, DescriptionText } from '@/features/attachments/IssueAttachments.tsx';
import { WorktreeStatePlate } from '@/features/worktree/WorktreeCard.tsx';
import { WorktreeDetail } from '@/features/worktree/WorktreeDetail.tsx';
import { latestName } from '@/lib/agent-picker.ts';
import type { Issue, IssueItemVersion } from '@/lib/api/types.ts';
import { providerLabel } from '@/lib/claude-provider.ts';
import { FOLLOW_UP_NAMES, FOLLOW_UPS, followUpSetting } from '@/lib/follow-ups.ts';
import { formatFull } from '@/lib/format.ts';
import {
  infoSession,
  infoSessionCount,
  infoTime,
  JUMP_TEXT,
  MAIN_BRANCH,
  MAIN_FREE,
  mergeWaits,
  NOT_STARTED,
} from '@/lib/issue-brief.ts';
import { initialSessionLabel } from '@/lib/initial-session.ts';
import { planPlate, planView, versionLabel } from '@/lib/plan-review.ts';
import { worktreeFault } from '@/lib/worktree.ts';
import type { IssueJump } from './issue-jump.ts';
import { IssueSection } from './IssueSection.tsx';
import type { Lifecycle } from './use-lifecycle.ts';
import { useNow } from './use-now.ts';
import { useWorkbenchFrame } from './workbench-context.ts';
import { displayStatus, needsReopen } from '@/lib/workflow-state.ts';

/** What Issue 信息 is given by the issue column around it. */
export interface InfoProps {
  issue: Issue;
  /** The workflow picker's request, and whether a change is on its way. */
  lifecycle: Lifecycle;
  /** The draft's start, which the picker's 启动 waits for. */
  desk: DeskActions;
  /** Scrolls the issue column to a block (the header's popover or sheet closes first). */
  onJump: (target: IssueJump) => void;
  /** Leaving Issue 信息 for something else (a row of the queue, a state picked): the header's popover or sheet closes. */
  onLeave?: () => void;
}

/** The facts' grid: the labels' column, then what they say. */
const FACTS = 'grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 text-[0.9375rem]';

/** Issue 信息 as a block of the issue column, its top block's ground running to the sheet's edges. */
export function IssueMeta(props: InfoProps) {
  return (
    <IssueSection
      title="Issue 信息"
      mark={<FileText />}
      bodyClassName="overflow-hidden pt-0 pb-1"
      block={{ key: 'info' }}
    >
      <IssueInfo {...props} />
    </IssueSection>
  );
}

/**
 * Issue 信息 (issue header plan「6. Issue 信息」), one content for the issue column's block, the
 * header's popover on a desktop and its sheet on a phone, set 16px in from their sides: on top, on
 * a light ground, how the issue stands now (`InfoNow`); under it what the issue is: its description
 * (the first lines, the rest on request), acceptance criteria, its initial session (规划 · plan
 * mode, session-kinds spec A「Issue 上怎么显示」) and the sessions after it, the agent it runs with,
 * its dependencies and plan.
 */
export function IssueInfo(props: InfoProps) {
  const { issue } = props;
  return (
    <>
      <InfoNow {...props} />
      <dl className={FACTS}>
        <Fact label="描述">
          <Description issue={issue} />
        </Fact>
        {issue.run.extraRequirements !== null && (
          <Fact label="额外验收要求">
            <p className="leading-relaxed break-words whitespace-pre-wrap">{issue.run.extraRequirements}</p>
          </Fact>
        )}
        <Fact label="初始会话">
          <span data-initial-session>{initialSessionLabel(issue.run)}</span>
        </Fact>
        <Fact label="后续会话">
          <FollowUpFact issue={issue} />
        </Fact>
        <Fact label="Agent">
          <Configuration issue={issue} />
        </Fact>
        <Dependencies issue={issue} />
        <PlanEntry issue={issue} />
      </dl>
    </>
  );
}

/**
 * How the issue stands now, on a light ground: its workflow state, to change it; its workspace
 * (`WorkspaceNow`); its current session, how it stands and how many there are (`infoSession`); when
 * it last moved or ended, and when it was made (`infoTime`).
 */
function InfoNow({ issue, lifecycle, desk, onJump, onLeave }: InfoProps) {
  const now = useNow();
  const session = infoSession(issue, now, useCategoryOf());
  const time = infoTime(issue, now);
  return (
    <dl data-info-now className={cn(FACTS, '-mx-4 border-b border-panel-edge bg-secondary px-4')}>
      <Fact label="状态">
        <WorkflowStatePicker
          issue={issue}
          onSelect={(action, categoryId) => {
            onLeave?.();
            lifecycle.request(action, categoryId);
          }}
          disabled={lifecycle.busy}
          startDisabled={desk.start.disabled}
        />
      </Fact>
      <Fact label="工作区">
        <WorkspaceNow issue={issue} onJump={onJump} onLeave={onLeave} />
      </Fact>
      <Fact label="会话">
        {session.kind === 'none' ? (
          <span className="text-muted-foreground">{NOT_STARTED}</span>
        ) : (
          <div data-info-session className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Lamp tone={session.lamp.tone} size="sm" breathe={session.lamp.breathe} />
            <span className="font-mono text-[0.8125rem] font-semibold">
              #{session.number} {session.name}
            </span>
            <span>{session.line}</span>
            <Jump onClick={() => onJump('sessions')}>{infoSessionCount(session.count)}</Jump>
          </div>
        )}
      </Fact>
      <Fact label="时间">
        <p data-info-time>
          <time dateTime={time.leadAt ?? undefined} title={time.leadAt ? formatFull(time.leadAt) : undefined}>
            {time.lead}
          </time>{' '}
          <time dateTime={issue.createdAt} title={formatFull(issue.createdAt)} className="text-muted-foreground">
            · {time.made}
          </time>
        </p>
      </Fact>
    </dl>
  );
}

/** A link of Issue 信息 to the block of the column that acts on what it shows. */
function Jump({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-0.5 text-left text-[0.8125rem] font-bold underline decoration-input underline-offset-[3px] hover:decoration-foreground"
    >
      {children}
      <ChevronRight aria-hidden className="size-3.5 shrink-0" />
    </button>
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

/** A description longer than this shows its first lines, and the rest when opened. */
const FOLD_LINES = 5;
const FOLD_CHARS = 360;

/** The text claude was given, exactly as written, its placeholders as chips, and the attachments under it. */
function Description({ issue }: { issue: Issue }) {
  const [open, setOpen] = useEntryState(`description:${issue.id}`, false);
  const text = issue.description;
  const tiles = <AttachmentTiles issueId={issue.id} attachments={issue.attachments} />;
  if (text.trim() === '')
    return (
      <>
        <span className="text-muted-foreground">还没有写</span>
        {issue.attachments.length > 0 && <div className="mt-2 mb-1">{tiles}</div>}
      </>
    );
  const long = text.split('\n').length > FOLD_LINES || text.length > FOLD_CHARS;
  return (
    <>
      <p className={cn('leading-relaxed break-words whitespace-pre-wrap', long && !open && 'line-clamp-5')}>
        <DescriptionText issueId={issue.id} text={text} attachments={issue.attachments} />
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="-mx-1.5 mt-0.5 flex h-8 items-center gap-1 rounded-sm px-1.5 text-[0.8125rem] font-semibold text-muted-foreground transition-colors hover:bg-accent"
        >
          {open ? '收起' : '展开描述'}
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      )}
      {issue.attachments.length > 0 && <div className="mt-2 mb-1">{tiles}</div>}
    </>
  );
}

function agentLine(
  agent: string | undefined,
  model: string | null | undefined,
  effort: string | null | undefined,
  provider?: string | null,
): string {
  const name =
    agent === 'claude' ? providerLabel(provider === undefined ? 'subscription' : provider) : agentLabel(agent);
  const shown = agent && model ? (latestName({ agent, model }) ?? model) : model;
  return `${name} · ${shown ?? '默认模型'} · Effort ${effort ?? '默认'}`;
}


/**
 * The sessions after the initial one (session-kinds spec A「后续会话」): 执行, always on, with what it
 * runs on (跟随提示词页, or its own choice); then what starts once the work is done (follow-up
 * PRD「做完后的接力」), Code Review, then verification, each ticked with what it runs on; neither, the
 * sessions check their own work. 修改 while the issue is not over: a started issue can still change
 * them and its additional requirements, for the sessions after.
 */
function FollowUpFact({ issue }: { issue: Issue }) {
  const { editIssue } = useWorkbenchFrame();
  const setting = followUpSetting(issue.run);
  const on = FOLLOW_UPS.filter((kind) => setting[kind] !== null);
  const execute = setting.execute.own;
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
      <p data-follow-up-setting className="min-w-0 leading-relaxed">
        <span className="block">
          {FOLLOW_UP_NAMES.execute}
          <span className="text-muted-foreground">
            {' · '}
            {execute ? agentLine(execute.agent, execute.model, execute.effort, execute.provider) : '跟随提示词页'}
          </span>
        </span>
        {on.length === 0 ? (
          <span className="block">Code Review 关闭 · 不验证</span>
        ) : (
          on.map((kind, index) => {
            const own = setting[kind]!.own;
            return (
              <span key={kind} className="block">
                {index > 0 && <span className="text-muted-foreground">然后 </span>}
                {kind === 'verification' ? '验证：自动' : FOLLOW_UP_NAMES[kind]}
                <span className="text-muted-foreground">
                  {' · '}
                  {own ? agentLine(own.agent, own.model, own.effort, own.provider) : '跟随提示词页'}
                </span>
              </span>
            );
          })
        )}
        {on.length > 0 && issue.run.verificationMode === 'off' && <span className="block">验证：不验证</span>}
        {issue.run.workspace === 'worktree' && (
          <span className="block">
            合并：{issue.run.autoMerge ? '自动' : '点 Merge 开始'}
            {setting.merge?.own &&
              ` · ${agentLine(setting.merge.own.agent, setting.merge.own.model, setting.merge.own.effort, setting.merge.own.provider)}`}
            {issue.run.autoMerge && <span className="text-muted-foreground"> · 进 To Merge 后排队自动合并</span>}
          </span>
        )}
      </p>
      {!needsReopen(issue) &&
        (editIssue ? (
          <button
            type="button"
            onClick={editIssue}
            className="shrink-0 text-[0.8125rem] font-semibold underline decoration-input underline-offset-4 hover:decoration-foreground"
          >
            修改
          </button>
        ) : (
          <Link
            to={v1.editIssue(issue.id)}
            className="shrink-0 text-[0.8125rem] font-semibold underline decoration-input underline-offset-4 hover:decoration-foreground"
          >
            修改
          </Link>
        ))}
    </div>
  );
}

/** The initial session's configuration; the current session's as well when it runs with something else. */
function Configuration({ issue }: { issue: Issue }) {
  const own = agentLine(issue.run.agent, issue.run.model, issue.run.effort, issue.run.provider);
  const { session } = issue.run;
  const current = session
    ? agentLine(session.agent, session.model, session.effort, session.provider ?? null)
    : undefined;
  if (!current || current === own) return <span>{own}</span>;
  return (
    <div className="space-y-0.5">
      <p>
        <span className="text-muted-foreground">初始会话 </span>
        {own}
      </p>
      <p>
        <span className="text-muted-foreground">当前会话 </span>
        {current}
      </p>
    </div>
  );
}

/** What the issue depends on, and what depends on it, from the issues of its project. */
function Dependencies({ issue }: { issue: Issue }) {
  const { links } = useWorkbenchFrame();
  const issues = useIssues(issue.projectId).data ?? [];
  const on = issues.filter((other) => issue.dependsOn.includes(other.id));
  const by = issues.filter((other) => other.dependsOn.includes(issue.id));
  const row = (other: Issue) => (
    <li key={other.id} className="flex items-center gap-2">
      <IssueStatusPlate status={displayStatus(other)} />
      <Link
        to={links.issue(other.id)}
        className="min-w-0 truncate underline decoration-input underline-offset-4 hover:decoration-foreground"
      >
        <IssueNumber number={other.number} /> {other.title}
      </Link>
    </li>
  );
  return (
    <>
      <Fact label="依赖">
        {issue.dependsOn.length === 0 ? (
          <span className="text-muted-foreground">没有</span>
        ) : (
          <ul className="space-y-1.5">
            {on.length > 0 ? on.map(row) : <li className="text-muted-foreground">{issue.dependsOn.length} 个</li>}
          </ul>
        )}
      </Fact>
      <Fact label="被依赖">
        {by.length === 0 ? (
          <span className="text-muted-foreground">没有</span>
        ) : (
          <ul className="space-y-1.5">{by.map(row)}</ul>
        )}
      </Fact>
    </>
  );
}

const PLATE_TONE: Record<string, PlateTone> = {
  pending: 'ink',
  revised: 'ink',
  executed: 'ink',
  cancelled: 'faint',
};

/** The newest version of the issue's plan and how it stands; it opens the review in the detail area. */
function PlanEntry({ issue }: { issue: Issue }) {
  const { links } = useWorkbenchFrame();
  const items = useIssueItems(issue.id).data ?? [];
  const latest = items
    .filter((item) => item.type === 'plan')
    .flatMap((item) => item.versions)
    .sort((a, b) => b.version - a.version)[0];
  return (
    <Fact label="plan">
      {latest ? (
        <PlanLink issueId={issue.id} version={latest} to={links.plan(issue.id, latest.issueItemId, latest.version)} />
      ) : (
        <span className="text-muted-foreground">还没有</span>
      )}
    </Fact>
  );
}

function PlanLink({ version, to }: { issueId: string; version: IssueItemVersion; to: string }) {
  const view = planView(version);
  return (
    <Link
      to={to}
      aria-label={`打开 plan ${versionLabel(version.version)}`}
      className="-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 py-0.5 transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
    >
      <VersionMark>{versionLabel(version.version)}</VersionMark>
      {view.kind === 'unknown' ? (
        <Plate tone="unknown">{version.state}</Plate>
      ) : (
        <Plate tone={PLATE_TONE[view.kind] ?? 'unknown'}>{planPlate(view)}</Plate>
      )}
      <span className="text-[0.8125rem] text-muted-foreground">打开审阅</span>
      <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
    </Link>
  );
}

type WorkspaceProps = Pick<InfoProps, 'issue' | 'onJump' | 'onLeave'>;

/**
 * The workspace of Issue 信息 (issue header plan「6」): a worktree issue's worktree (`WorktreeNow`),
 * else the main branch: 没有占用; the hold badge's face and the issues waiting for it, with 释放主分支
 * (`HoldRows`); or the queue badge's face and who holds the place, with the way to 立即开始 and
 * 取消排队 in the column's 排队 (`QueueCard inline`). 改成 worktree whenever it can switch, holding or not.
 */
function WorkspaceNow({ issue, onJump, onLeave }: WorkspaceProps) {
  if (issue.run.workspace === 'worktree') return <WorktreeNow issue={issue} onJump={onJump} onLeave={onLeave} />;
  const holds = issue.run.mainHold !== null;
  const queued = isQueued(issue);
  return (
    <div data-info-workspace="main" className="grid gap-1">
      <SwitchToWorktree issue={issue}>
        <span className="flex flex-wrap items-center gap-2">
          {MAIN_BRANCH}
          {!holds && !queued && <span className="text-muted-foreground">· {MAIN_FREE}</span>}
          <HoldBadge issue={issue} size="lg" inert />
          <QueueBadge issue={issue} size="lg" inert />
        </span>
      </SwitchToWorktree>
      {(holds || queued) && <HoldRows issue={issue} onLeave={onLeave} />}
      {queued && !holds && (
        <p>
          <Jump onClick={() => onJump('queue')}>{JUMP_TEXT.queue}</Jump>
        </p>
      )}
    </div>
  );
}

/**
 * The rows of the queue card for the issue's place (`QueueCard inline`), set back to the facts' text:
 * holding it, the issues waiting for it and 释放主分支; waiting for it, who holds it.
 */
function HoldRows({ issue, onLeave }: Pick<WorkspaceProps, 'issue' | 'onLeave'>) {
  return (
    <div className="-mx-3">
      <QueueCard projectId={issue.projectId} from={issue} inline onLeave={() => onLeave?.()} />
    </div>
  );
}

/**
 * A worktree issue's: worktree and its state plate, the hold badge's face while its merge holds the
 * project directory (B1: its turn over, the issue in To Merge) or the queue badge's while it waits
 * for it, the detail its tag opens (`WorktreeDetail bare`); holding, the issues waiting and
 * 释放主分支 (`HoldRows`); waiting, whom the merge waits for; the way to the column's worktree block
 * for merging and Rebase, or to 待你处理 while the directory is missing (the block is there then).
 * None before it is made: there is nothing to merge.
 */
function WorktreeNow({ issue, onJump, onLeave }: WorkspaceProps) {
  const fault = worktreeFault(issue);
  return (
    <div data-info-workspace="worktree" className="grid gap-1">
      <span className="flex flex-wrap items-center gap-2">
        worktree
        <WorktreeStatePlate issue={issue} />
        <HoldBadge issue={issue} size="lg" inert />
        <QueueBadge issue={issue} size="lg" inert />
      </span>
      <WorktreeDetail issue={issue} bare />
      {issue.run.mainHold && <HoldRows issue={issue} onLeave={onLeave} />}
      {isQueued(issue) && <p className="text-[0.78125rem] text-muted-foreground">{mergeWaits(issue.run.queue!)}</p>}
      {fault ? (
        <p>
          <Jump onClick={() => onJump('pending')}>{JUMP_TEXT.pending}</Jump>
        </p>
      ) : (
        issue.run.worktree && (
          <p>
            <Jump onClick={() => onJump('worktree')}>{JUMP_TEXT.worktree}</Jump>
          </p>
        )
      )}
    </div>
  );
}

/** A main-branch issue's workspace line (`children`) with 改成 worktree beside it while it can switch, and why it cannot now. */
function SwitchToWorktree({ issue, children }: { issue: Issue; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const project = useProject(issue.projectId).data;
  const devices = useDevices().data;
  const reason = switchBlock(
    issue,
    project?.deviceId,
    devices?.some((d) => d.id === project?.deviceId && d.online) ?? false,
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {children}
        {canSwitchWorktree(issue) && (
          <Button size="sm" variant="secondary" disabled={!!reason} title={reason} onClick={() => setOpen(true)}>
            改成 worktree
          </Button>
        )}
      </div>
      {canSwitchWorktree(issue) && reason && <p className="mt-1 text-xs text-muted-foreground">{reason}</p>}
      {open && <SwitchToWorktreeDialog issue={issue} onClose={() => setOpen(false)} />}
    </>
  );
}
