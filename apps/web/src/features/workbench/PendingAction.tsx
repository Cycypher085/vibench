import { FileDialog, FileGrid, opensInViewer } from '@/features/files/FileViewer.tsx';
import { PathChip } from '@/features/files/FileChip.tsx';
import { Conclusion } from '@/features/submissions/SubmissionSection.tsx';
import { ReportAgain } from './SessionSummary.tsx';
import { cn } from 'cn';
import { ChevronDown, PencilLine, Reply, RotateCcw, TriangleAlert } from 'lucide-react';
import { createContext, type MouseEvent, type ReactNode, useContext, useState } from 'react';
import { Link } from 'react-router';
import { useEntryState } from '@/app/entry-memory.ts';
import {
  useDeviceName,
  useFileText,
  useIssueItems,
  useReportSubmissions,
  usePendingQuestion,
  useTimeline,
  useVersionContent,
} from '@/app/queries.ts';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { LazyMarkdown } from '@/components/LazyMarkdown.tsx';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { ApiFault, SignalMark, VersionMark } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { useMediaQuery, WIDE_SCREEN } from '@/components/use-media-query.ts';
import { AllArtifactsDialog } from '@/features/artifacts/AllArtifactsDialog.tsx';
import { SubmissionGroup } from '@/features/artifacts/SubmissionGroup.tsx';
import { type DeskActions, useDeskActions } from '@/features/session/use-desk-actions.ts';
import { ExecutePlanDialog } from '@/features/session/ExecutePlanDialog.tsx';
import { UsageLimitPanel } from '@/features/session/UsageLimitPanel.tsx';
import { QuestionCard } from '@/features/timeline/QuestionCard.tsx';
import { QuestionForm } from '@/features/timeline/QuestionForm.tsx';
import { SessionReadOnly } from '@/features/timeline/parts.tsx';
import { RequestEntry } from '@/features/timeline/RequestEntry.tsx';
import { MergeButton, useMergeBlock } from '@/features/worktree/MergeButton.tsx';
import { reportParagraph } from '@/lib/submissions.ts';
import type { ArtifactSubmission, AssistantTextItem, FileRef, Issue, IssueItem, IssueItemVersion, Session, Submission } from '@/lib/api/types.ts';
import { artifactSubmissions, visibleSubmissions } from '@/lib/artifact-submissions.ts';
import { attentionReport, pathTarget, reportFiles, reportParts } from '@/lib/attention-report.ts';
import {
  attentionHeading,
  attentionLabel,
  attentionNote,
  categoryPaint,
  resumeRefusal,
  waitingDetail,
} from '@/lib/attention.ts';
import { blockNotes } from '@/lib/issue-blocks.ts';
import { backgroundStopNotice } from '@/lib/labels.ts';
import { slotClass } from '@/lib/signal-scheme.ts';
import { acceptLabel, acceptPending, mergeOutcome, verdictOutcome } from '@/lib/workflow-state.ts';
import { formatSpan, formatWhen } from '@/lib/format.ts';
import { planOf, unsentReview, versionLabel } from '@/lib/plan-review.ts';
import { waitingVersion } from '@/lib/plan-versions.ts';
import { availableActions, issueSessions, readOnlyNote } from '@/lib/session-state.ts';
import { cardView } from '@/lib/question.ts';
import { lastReply, replyBefore } from '@/lib/workbench-view.ts';
import { queueFailure, queueWhat } from '@/lib/main-branch.ts';
import { IssueSection } from './IssueSection.tsx';
import type { Lifecycle } from './use-lifecycle.ts';
import { useNow } from './use-now.ts';
import { useWorkbenchFrame } from './workbench-context.ts';

/**
 * The one thing the issue waits on, at the top of the issue column in the colour of its reason's
 * category (its label says why, beside it how long and for which session), only while it needs attention:
 * the questions to answer, the plan to review or execute, the error, what claude said last… and
 * the actions for it. Handled, it folds away; what came of it shows in the session and later on
 * the timeline. 回复 puts the cursor in the session pane's composer. `onRework`: 返工, the rework
 * sheet, by a verification's verdict (passed and to confirm besides 确认通过, failed) and a merge's
 * failed verification. `onMerge`: Merge, the merge dialog, for an issue in To Merge.
 */
export function PendingAction({
  issue,
  lifecycle,
  onRework,
  onMerge,
  onNewSession,
}: {
  issue: Issue;
  lifecycle: Lifecycle;
  onRework?: () => void;
  onMerge?: () => void;
  /** 新建会话, offered again when a queued new session did not start. */
  onNewSession?: () => void;
}) {
  const now = useNow();
  const attention = issue.run.attention!;
  const paint = categoryPaint(useCategoryOf()(attention.reason));
  // The main session, numbered as the session list numbers it.
  const number = issueSessions(issue).findIndex((session) => session.id === issue.run.session?.id) + 1;
  // On a phone the label takes the whole row, never cut: how long and for which session open the sheet instead.
  const wide = useMediaQuery(WIDE_SCREEN);
  const waited = (
    <span data-waited className={wide ? 'truncate' : undefined}>
      等了 <span className="font-mono text-xs tabular">{formatSpan(now - Date.parse(attention.since))}</span>
      {issue.run.session && (
        <>
          {' · '}
          <span className="font-mono text-xs">
            {number > 0 && <span className="tabular opacity-80">#{number} </span>}
            {issue.run.session.name}
          </span>
        </>
      )}
    </span>
  );
  return (
    <IssueSection
      id="pending-action"
      title="待你处理"
      mark={<SignalMark slot={paint} />}
      note={attentionHeading(attention.reason)}
      aside={wide ? waited : undefined}
      look="pending"
      signal={slotClass(paint)}
      block={{
        key: 'pending',
        label: attentionLabel(attention.reason),
        note: blockNotes.waited(formatSpan(now - Date.parse(attention.since))),
        paint,
      }}
    >
      {!wide && <p className="-mt-1 mb-3 text-[0.8125rem] text-muted-foreground">{waited}</p>}
      {issue.run.session?.backgroundStop && <BackgroundStopNotice stop={issue.run.session.backgroundStop} />}
      <NewSession value={onNewSession}>
        <Pending issue={issue} lifecycle={lifecycle} onRework={onRework} onMerge={onMerge} onNewSession={onNewSession} />
      </NewSession>
    </IssueSection>
  );
}

/**
 * The server stopped the background tasks of the session this card is about, and the user has given
 * it no input since (Session.backgroundStop): whatever the card waits for, what the agent handed in
 * may be touched by it. Over everything else on the card, in the caution colours, whatever the reason.
 */
function BackgroundStopNotice({ stop }: { stop: NonNullable<Session['backgroundStop']> }) {
  return (
    <p
      role="status"
      data-background-stop
      className="mb-4 flex gap-2.5 rounded-md border border-[color-mix(in_oklch,var(--hand)_55%,transparent)] bg-caution-ground px-3.5 py-2.5 text-[0.875rem] leading-relaxed text-caution-ink wrap-anywhere"
    >
      <TriangleAlert aria-hidden className="mt-[0.2em] size-4 shrink-0" />
      <span>{backgroundStopNotice(stop)}</span>
    </p>
  );
}

/** Scrolls the issue column back up to 待你处理, at once when the user asks for less motion. */
export function scrollToPending(event: MouseEvent<HTMLElement>) {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  event.currentTarget
    .closest('section[aria-label="Issue"]')
    ?.querySelector('#pending-action')
    ?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
}

function Pending({
  issue,
  lifecycle,
  onRework,
  onMerge,
  onNewSession,
}: {
  issue: Issue;
  lifecycle: Lifecycle;
  onRework?: () => void;
  onMerge?: () => void;
  onNewSession?: () => void;
}) {
  const attention = issue.run.attention!;
  switch (attention.reason) {
    case 'queue_failed':
      return <QueueFailedTask issue={issue} onMerge={onMerge} onNewSession={onNewSession} />;
    case 'merge_ready':
      return <MergeReadyTask issue={issue} onMerge={onMerge} />;
    case 'merge_incomplete':
      return <MergeIncompleteTask issue={issue} onMerge={onMerge} />;
    case 'merge_verification_failed':
      return <VerdictTask issue={issue} action={onRework && <ReworkButton onRework={onRework} />} />;
    case 'merge_needs_user':
      return (
        <VerdictTask
          issue={issue}
          action={
            <Button onClick={lifecycle.accept} disabled={lifecycle.pending.end !== undefined}>
              {lifecycle.pending.end === 'done' ? acceptPending(issue) : acceptLabel(issue)}
            </Button>
          }
        />
      );
    case 'verification_needs_user':
    case 'verification_passed':
      // Not agreeing with the verdict: 返工 besides 确认通过.
      return (
        <VerdictTask
          issue={issue}
          action={
            <>
              <Button onClick={lifecycle.accept} disabled={lifecycle.pending.end !== undefined}>
                {lifecycle.pending.end === 'done' ? acceptPending(issue) : acceptLabel(issue)}
              </Button>
              {onRework && <ReworkButton onRework={onRework} secondary />}
            </>
          }
        />
      );
    case 'verification_failed':
      return <VerdictTask issue={issue} action={onRework && <ReworkButton onRework={onRework} />} />;
    case 'verification_missing':
      return (
        <SessionTask issue={issue} buttons={['reply']}>
          <p className={TEXT}>这条验证会话没有留下验证结论。可以发消息让它继续检查并写下结果，由 Reporter 整理。</p>
          <div className="mt-3">
            <ReportWords issue={issue} />
          </div>
        </SessionTask>
      );
    case 'review_missing':
      return (
        <SessionTask issue={issue} buttons={['reply']}>
          <p className={TEXT}>这条 Code Review 会话没有留下报告。可以发消息让它补写报告，由 Reporter 整理。</p>
          <div className="mt-3">
            <ReportWords issue={issue} />
          </div>
        </SessionTask>
      );
    case 'question':
      return <QuestionTask issue={issue} />;
    case 'plan':
      return <PlanTask issue={issue} />;
    case 'error':
      return <ErrorTask issue={issue} />;
    case 'usage_limit':
      return <UsageLimitTask issue={issue} />;
    case 'development_done':
    case 'turn_end':
      return <TurnEndTask issue={issue} lifecycle={lifecycle} />;
    case 'interrupted':
      return (
        <SessionTask issue={issue} buttons={['reply']}>
          <p className={TEXT}>{at(attention.since, '你', '打断了会话')}。Agent 停下来了，等你下一步的指示。</p>
        </SessionTask>
      );
    case 'resume_needed': {
      if (resumeRefusal(issue.run)) return <RefusedResume issue={issue} />;
      return (
        <SessionTask issue={issue} buttons={['reply']} gone>
          <p className={TEXT}>
            会话随 Dispatcher 重启中断了，没有自动恢复：{attentionNote(attention.note) || '原因未知'}。
          </p>
          <p className={NOTE}>{BY_MESSAGE}</p>
        </SessionTask>
      );
    }
    case 'reopened':
      return (
        <SessionTask issue={issue} buttons={['reply', 'retry']} gone>
          <p className={TEXT}>
            {at(attention.since, '你', '重新打开了执行')}。会话不会自己接着做：发一条消息，它就接着原来的上下文做。
          </p>
          {issue.run.status === 'error' && (
            <p className={NOTE}>这个 Issue 当初没有启动成功，没有可以恢复的会话，可以从头重试。</p>
          )}
        </SessionTask>
      );
    default:
      return <p className={TEXT}>{attentionNote(attention.note)}</p>;
  }
}

/**
 * The server's own resume refused in its preflight (KI-85): why, in words. The device's own errors
 * (a privacy prompt, an unexpected error, a timeout) name the session's device and say what to do;
 * a privacy prompt's locations show in Chinese, the others' raw text folds under 诊断信息. Any other
 * code shows its raw text, as a refused start does.
 */
function RefusedResume({ issue }: { issue: Issue }) {
  const device = useDeviceName(issue.run.session?.deviceId);
  const refusal = resumeRefusal(issue.run, { device, agent: issue.run.session?.agent })!;
  return (
    <SessionTask issue={issue} buttons={['reply']} gone>
      <p className={TEXT}>会话随 Dispatcher 重启中断了，自动恢复失败{refusal.reason ? `：${refusal.reason}` : ''}。</p>
      {refusal.hint && <p className={cn(TEXT, 'mt-1')}>{refusal.hint}</p>}
      <FailureText words={refusal} />
      <p className={NOTE}>{refusal.hint ? BY_MESSAGE : `解决之后，${BY_MESSAGE}`}</p>
    </SessionTask>
  );
}

/**
 * Why something did not start, with its code: in the open, or, where words say what it means and
 * nothing is laid out (a device's unexpected error, a timeout), folded under 诊断信息 for tracking it down.
 */
function FailureText({ words }: { words: { code: string; hint?: string; detail: string | null; raw?: string } }) {
  const code = <span className="block opacity-80">{words.code}</span>;
  if (words.detail === null && words.hint)
    return (
      <details className="mt-2">
        <summary className="cursor-pointer py-1 text-[0.8125rem] text-muted-foreground">诊断信息</summary>
        <pre className="mt-1 max-h-60 overflow-auto font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
          {words.raw ?? '没有错误文本'}
          {code}
        </pre>
      </details>
    );
  return (
    <pre className={FAILURE}>
      {words.detail ?? '没有错误文本'}
      {code}
    </pre>
  );
}

const TEXT = 'text-[0.9375rem] leading-relaxed';
const NOTE = 'mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground';
/** Raw text of why something did not start, with its code under it (排队的任务没能开始, 自动恢复失败). */
const FAILURE =
  'mt-2 max-h-60 overflow-auto rounded-md border border-[color-mix(in_oklch,var(--danger)_45%,transparent)] bg-danger-ground p-3 font-mono text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap text-danger-ink';

/** "你在 14:05 打断了会话", "你 5 分钟前打断了会话"… */
function at(iso: string, who: string, what: string): string {
  const when = formatWhen(iso);
  if (when === '刚刚') return `${who}刚刚${what}`;
  if (when.endsWith('前')) return `${who} ${when}${what}`;
  return `${who}在 ${when} ${what}`;
}

/**
 * What the Reporter made of the session (its conclusion, the items left for the user to check, and
 * `lead` over them), boxed in the ground of the category: inside 待你处理 only this is tinted, so it
 * reads apart from claude's own words under it. Nothing to say: nothing.
 */
function ReporterNote({
  conclusion,
  confirmItems = [],
  lead,
}: {
  conclusion: string | null;
  confirmItems?: string[];
  lead?: ReactNode;
}) {
  if (!conclusion && confirmItems.length === 0 && !lead) return null;
  return (
    <div
      data-reporter-note
      className="space-y-2 rounded-md border border-[color-mix(in_oklch,var(--s-edge)_70%,var(--card))] bg-s-ground px-3.5 py-3"
    >
      {lead}
      <Conclusion conclusion={conclusion} confirmItems={confirmItems} />
    </div>
  );
}

/**
 * What the report that raised the attention handed in, laid out alike on every card a report raises
 * (kb/docs/web/workbench.md「待你处理」), each part only when the report has it: what the Reporter
 * made of the turn, boxed (`ReporterNote`: the conclusion, the items left to confirm); claude's own
 * last words under it, on the sheet, a path in them that names a file of the report opening it
 * (`LastWords`); the verification and the Code Review, each under a rule (`RecordBlock`: a line of
 * its report, the way to its record, its evidence); the artifacts submission (`ReportArtifacts`). No
 * such report (a turn that called no tool, a Reporter that failed): claude's words only, nothing of
 * an earlier report (`attentionReport`).
 */
function ReportWords({ issue }: { issue: Issue }) {
  const report = attentionReport(issue);
  const ids = report?.submissions.map((held) => held.id) ?? [];
  const list = useReportSubmissions(issue.id, ids);
  const parts = report ? reportParts(report, list.data) : undefined;
  const verification = parts?.verification;
  const review = parts?.review;
  return (
    <div className="space-y-4">
      {report && (
        <ReporterNote
          conclusion={report.conclusion}
          confirmItems={report.confirmItems}
          lead={report.verdict === 'needs_user' && <p className="font-semibold">还有 {report.confirmItems.length} 项要你确认</p>}
        />
      )}
      <LastWords issueId={issue.id} sessionId={issue.run.session?.id} files={parts ? reportFiles(parts) : NO_FILES} />
      {list.error ? (
        <ApiFault error={list.error} title="读不到这次回报交的报告和文件" />
      ) : (
        ids.length > 0 && !list.data && <Reading />
      )}
      {verification && <RecordBlock issueId={issue.id} kind="verification" report={verification.report} files={verification.files} />}
      {review && <RecordBlock issueId={issue.id} kind="review" report={review.report} files={review.files} />}
      {parts && parts.artifacts.length > 0 && <ReportArtifacts issue={issue} turn={parts.artifacts} list={list.data} />}
    </div>
  );
}

const RECORD = {
  verification: { report: '验证报告', record: '看完整的验证记录', evidence: '验证记录中的证据' },
  review: { report: 'Code Review 报告', record: '看完整的 Code Review 记录', evidence: 'Code Review 报告中的证据' },
} as const;

/**
 * The verification or the Code Review the report handed in, under a rule: its report's first
 * paragraph on one line (none when it handed in evidence only), the way to its record (which shows
 * the latest one whole), and its evidence under a heading of its own.
 */
export function RecordBlock({
  issueId,
  kind,
  report,
  files,
  inTurn = false,
}: {
  issueId: string;
  kind: 'verification' | 'review';
  report: FileRef | null;
  files: FileRef[];
  inTurn?: boolean;
}) {
  const words = RECORD[kind];
  return (
    <div data-record={kind} className="space-y-3 border-t border-panel-edge pt-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {report && <ReportLine issueId={issueId} report={report} label={words.report} />}
        {inTurn ? (
          report && <FileGrid issueId={issueId} files={[report]} compact label={words.report} />
        ) : (
          <button
            type="button"
            onClick={(event) => toRecord(event, kind)}
            className="text-[0.8125rem] font-semibold text-foreground underline decoration-input underline-offset-4 hover:decoration-foreground"
          >
            {words.record}
          </button>
        )}
      </div>
      {files.length > 0 && (
        <div>
          <p className="mb-1.5 text-[0.8125rem] text-muted-foreground">{words.evidence}</p>
          <FileGrid issueId={issueId} files={files} compact label={words.evidence} />
        </div>
      )}
    </div>
  );
}

/** A report's first paragraph on one line, cut at the edge, after its name. */
function ReportLine({ issueId, report, label }: { issueId: string; report: FileRef; label: string }) {
  const content = useFileText(issueId, report);
  const line = content.error ? '读不到报告的内容' : content.data ? (reportParagraph(content.data.text) ?? '') : '';
  return (
    <p data-report-line className="flex min-w-0 flex-1 basis-60 items-baseline gap-2 text-[0.8125rem]">
      <span className="shrink-0 font-semibold">{label}</span>
      <span className="min-w-0 truncate text-muted-foreground">{line}</span>
    </p>
  );
}

const NO_FILES: FileRef[] = [];

// ---- To Merge ----

/**
 * 等你合并 (To Merge plan「进入 To Merge」): accepted, the work is not in the target yet; where it goes
 * and how far the branch is ahead, and Merge.
 */
function MergeReadyTask({ issue, onMerge }: { issue: Issue; onMerge?: () => void }) {
  const detail = waitingDetail(issue.run, {});
  return (
    <MergeTask issue={issue} onMerge={onMerge} buttons={[]}>
      <p className={TEXT}>
        {at(issue.run.attention!.since, '你', '让 Issue 进入了 To Merge')}，工作还没合进目标分支。点 Merge
        开一条合并会话。{mergeOutcome(issue)}
      </p>
      {detail && <p className={cn(NOTE, 'wrap-anywhere')}>{detail}</p>}
    </MergeTask>
  );
}

/**
 * 合并没有完成: git says the branch is not in the target, or the worktree has changes not committed,
 * whatever the merge session said; what its report handed in under it (`ReportWords`). Merge again,
 * or 回复.
 */
function MergeIncompleteTask({ issue, onMerge }: { issue: Issue; onMerge?: () => void }) {
  const target = issue.run.worktree?.target;
  return (
    <MergeTask issue={issue} onMerge={onMerge} buttons={['reply']}>
      <p className={TEXT}>
        合并会话这一回合结束了，但 git 显示任务分支还没有并入{target ? ` ${target}` : '目标分支'}，或者 worktree
        里还有没提交的改动，执行尚未结束。可以再点 Merge 开一条合并会话，也可以在合并会话里接着发消息。
      </p>
      <div className="mt-3">
        <ReportWords issue={issue} />
      </div>
    </MergeTask>
  );
}

/** A merge task's buttons: Merge first, the session's after; why Merge cannot be pressed under them. */
function MergeTask({
  issue,
  onMerge,
  buttons,
  children,
}: {
  issue: Issue;
  onMerge?: () => void;
  buttons: SessionButton[];
  children: ReactNode;
}) {
  const blocked = useMergeBlock(issue);
  return (
    <>
      <SessionTask
        issue={issue}
        buttons={buttons}
        lead={onMerge && <MergeButton issue={issue} blocked={blocked} onMerge={onMerge} />}
      >
        {children}
      </SessionTask>
      {onMerge && blocked && <p className={NOTE}>{blocked}</p>}
    </>
  );
}

// ---- the question ----

/**
 * All the questions and their options, answered here as on the question card. A main session that
 * can only be read answers nothing: the questions as they were asked, why, and 新建会话 (SessionTask).
 */
function QuestionTask({ issue }: { issue: Issue }) {
  const { questionTabShown } = useWorkbenchFrame();
  const timeline = useTimeline(issue.run.session?.id);
  const { request, error, loading } = usePendingQuestion(issue.run.session, timeline.data);
  if (error) return <ApiFault error={error} title="读不到提问" />;
  if (timeline.error) return <ApiFault error={timeline.error} title="读不到会话记录，问题显示不出来" />;
  if (!timeline.data || loading) return <Reading />;
  if (!request) return <p className={NOTE}>这个提问已经不在等待，会话里有它的结果。</p>;
  const readOnly = issue.run.session?.readOnly ?? null;
  const view = cardView(request, readOnly);
  const reply = request.request.kind === 'question' ? replyBefore(timeline.data.items, request.requestId) : undefined;
  if (readOnly !== null)
    return (
      <SessionTask issue={issue} buttons={[]}>
        {reply && (
          <div className="mb-3">
            <ReplyText issueId={issue.id} reply={reply} files={NO_FILES} />
          </div>
        )}
        <SessionReadOnly value={readOnly}>
          <ol>{request.request.kind === 'question' ? <QuestionCard item={request} /> : <RequestEntry item={request} />}</ol>
        </SessionReadOnly>
      </SessionTask>
    );
  return (
    <>
      {reply && (
        <div className="mb-3">
          <ReplyText issueId={issue.id} reply={reply} files={NO_FILES} />
        </div>
      )}
      {view.kind === 'form' ? (
        <QuestionForm
          key={request.requestId}
          item={request}
          questions={view.questions}
          bare
          onTabShown={questionTabShown ? (tab) => questionTabShown(tab >= view.questions.length) : keepPlace}
        />
      ) : (
        <ol>
          <RequestEntry item={request} />
        </ol>
      )}
    </>
  );
}

/**
 * The questions are listed on a desktop: there are no tabs to move between. On a phone the page
 * brings the question, or the send button, into view (`questionTabShown`).
 */
function keepPlace() {}

// ---- the plan ----

/** The newest version that waits: its number, its title and its first lines, to review or execute. */
function PlanTask({ issue }: { issue: Issue }) {
  const items = useIssueItems(issue.id);
  const waiting = waitingVersion(items.data, issue.run.session?.id);
  if (items.error) return <ApiFault error={items.error} title="读不到 plan 的版本" />;
  if (!items.data) return <Reading />;
  if (!waiting) return <p className={NOTE}>这一版 plan 读不出来，请在会话栏里查看 Agent 的请求。</p>;
  return <WaitingPlan issueId={issue.id} item={waiting.item} version={waiting.version} />;
}

/** How many lines of the plan show under its title. */
const PLAN_LINES = 8;

function WaitingPlan({ issueId, item, version }: { issueId: string; item: IssueItem; version: IssueItemVersion }) {
  const { links } = useWorkbenchFrame();
  const content = useVersionContent(issueId, item.id, String(version.version));
  const [executing, setExecuting] = useState(false);
  const plan = content.data ? planOf(content.data.content, version.filePath, version.via) : undefined;
  // What the user wrote on it in the review and has not sent: it goes when the review is sent.
  const unsent = unsentReview(version);
  return (
    <>
      <div className="rounded-md border border-input bg-card px-4 py-3">
        <div className="flex items-start gap-2">
          <VersionMark className="mt-0.5">{versionLabel(version.version)}</VersionMark>
          <p
            className={cn(
              'min-w-0 flex-1 text-[0.9375rem] leading-snug font-bold wrap-anywhere',
              plan && !plan.title && 'text-muted-foreground',
            )}
          >
            {plan ? (plan.title ?? '没有标题的 plan') : '正在读取这一版…'}
          </p>
          {plan && <span className="shrink-0 font-mono text-xs text-muted-foreground tabular">{plan.lines} 行</span>}
        </div>
        {content.error ? (
          <div className="mt-2">
            <ApiFault error={content.error} title="读不到这一版 plan 的内容" />
          </div>
        ) : (
          plan && (
            <div className="md mt-2 max-h-56 overflow-hidden">
              <LazyMarkdown text={opening(plan.text)} />
            </div>
          )
        )}
      </div>
      {unsent && (
        <p data-unsent-review className="mt-2 flex items-center gap-1.5 text-[0.8125rem] font-semibold">
          <PencilLine aria-hidden className="size-3.5 shrink-0" />
          {unsent}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <Link to={links.plan(issueId, item.id, version.version)}>审阅</Link>
        </Button>
        <Button onClick={() => setExecuting(true)}>执行 Plan</Button>
      </div>
      {executing && <ExecutePlanDialog issueId={issueId} version={version} onClose={() => setExecuting(false)} />}
    </>
  );
}

/** The plan's first lines after its title: enough to recall which plan it is. */
function opening(text: string): string {
  const lines = text.split('\n');
  const title = lines.findIndex((line) => /^\s{0,3}#{1,6}\s/.test(line));
  return lines
    .slice(title >= 0 ? title + 1 : 0)
    .filter((line, index, all) => line.trim() !== '' || (index > 0 && all[index - 1]!.trim() !== ''))
    .slice(0, PLAN_LINES)
    .join('\n')
    .trim();
}

// ---- the queue for the main branch ----

/**
 * 排队的任务没能开始 (kb/docs/web/workbench.md「主分支」): what the queue was to do and why it could
 * not, the issue back as it was before it queued; the same thing offered again, by its kind.
 */
function QueueFailedTask({ issue, onMerge, onNewSession }: { issue: Issue; onMerge?: () => void; onNewSession?: () => void }) {
  const queue = issue.run.queue;
  const desk = useDeskActions(issue, issue.run.session);
  // The device the entry was to run on: a privacy prompt or an unexpected error there names it.
  const device = useDeviceName(queue?.deviceId);
  const failure = queue?.failure;
  const words = failure && queueFailure(failure, queue.kind, device);
  const lead =
    queue?.kind === 'execute' ? (
      <ExecuteAgain issue={issue} version={queue.version} />
    ) : queue?.kind === 'merge' ? (
      onMerge && <Button onClick={onMerge}>Merge</Button>
    ) : queue?.kind === 'start' ? (
      <Button onClick={desk.start.run} disabled={desk.start.disabled}>
        {desk.start.pending ? '启动中…' : '重新启动'}
      </Button>
    ) : queue?.kind === 'session' ? (
      // A main session that can only be read has SessionTask offer 新建会话 already.
      onNewSession && issue.run.session?.readOnly == null && <Button onClick={onNewSession}>新建会话</Button>
    ) : undefined;
  return (
    <SessionTask issue={issue} buttons={['reply']} lead={lead}>
      <p className={TEXT}>
        排队等主分支的「{queue ? queueWhat(queue) : '任务'}」轮到了，但没能开始
        {words?.reason ? `：${words.reason}。` : '，'}Issue 回到了排队之前的样子。
      </p>
      {words?.hint && <p className={cn(TEXT, 'mt-1')}>{words.hint}</p>}
      {words ? <FailureText words={words} /> : <pre className={FAILURE}>没有错误文本</pre>}
    </SessionTask>
  );
}

/** 执行 Plan again for the version that was queued, while it still waits. */
function ExecuteAgain({ issue, version }: { issue: Issue; version: number | null }) {
  const items = useIssueItems(issue.id);
  const [executing, setExecuting] = useState(false);
  const found =
    (items.data ?? [])
      .flatMap((item) => item.versions.map((held) => ({ item, version: held })))
      .find((held) => held.version.version === version && held.version.state === 'pending') ?? waitingVersion(items.data, issue.run.session?.id);
  if (!found) return null;
  return (
    <>
      <Button onClick={() => setExecuting(true)}>执行 Plan</Button>
      {executing && <ExecutePlanDialog issueId={issue.id} version={found.version} onClose={() => setExecuting(false)} />}
    </>
  );
}

// ---- the error ----

function ErrorTask({ issue }: { issue: Issue }) {
  const detail = issue.run.errorText ?? issue.run.session?.errorDetail ?? issue.run.session?.errorMessage;
  return (
    <SessionTask issue={issue} buttons={['retry', 'reply']} gone>
      <pre className="max-h-60 overflow-auto rounded-md border border-[color-mix(in_oklch,var(--danger)_45%,transparent)] bg-danger-ground p-3 font-mono text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap text-danger-ink">
        {detail ?? '没有错误文本'}
      </pre>
    </SessionTask>
  );
}

// ---- the usage limit ----

/** Claude's words, the reset and what happens next; 继续 now, 取消自动继续, or 回复 in the composer. */
function UsageLimitTask({ issue }: { issue: Issue }) {
  const { reply } = useWorkbenchFrame();
  const available = availableActions(issue);
  return (
    <UsageLimitPanel
      issue={issue}
      extra={
        available.send && (
          <Button variant="secondary" onClick={reply}>
            <Reply />
            回复
          </Button>
        )
      }
    />
  );
}

// ---- the verdict of a verification ----

/** 返工: the rework sheet, a new session that takes over with what to change (or the verdict alone). */
function ReworkButton({ onRework, secondary = false }: { onRework: () => void; secondary?: boolean }) {
  return (
    <Button variant={secondary ? 'secondary' : 'default'} onClick={onRework}>
      <RotateCcw />
      返工
    </Button>
  );
}

/**
 * The verification session's verdict (M3「结论之后」): which verification it was and when it came, of the
 * report that raised the attention, and what that report handed in (`ReportWords`), with what to do
 * about it (`action`: 确认通过, which does what the header's button does (`verdictOutcome`), and 返工 besides it
 * or alone after a verdict that did not pass). 回复 goes on in the session instead. A merge session's
 * verification after its conflicts (To Merge
 * plan「合并结果和自动完成」) is shown the same way: 不通过, nothing merged; 待你确认, merged and 完成
 * once checked.
 */
function VerdictTask({ issue, action }: { issue: Issue; action: ReactNode }) {
  const session = issue.run.session!;
  const reason = issue.run.attention!.reason;
  const passed = reason === 'verification_passed';
  const finish = verdictOutcome(issue);
  const report = attentionReport(issue);
  // Its verification was submitted when the report took effect.
  const number = report?.submissions.find((held) => held.kind === 'verification')?.number;
  // A main session that is not a verification session checked its own work (self-verification).
  const checker = session.source === 'verification' ? '验证会话对照需求和 plan 检查过' : '会话做完后自己验证过';
  const target = issue.run.worktree?.target ?? '目标分支';
  return (
    <SessionTask issue={issue} buttons={['reply']} lead={action}>
      <p className={TEXT}>
        {number !== undefined && `第 ${number} 次验证`}
        {number !== undefined && (
          <span className="text-muted-foreground">
            ，交于 <time className="font-mono text-xs tabular">{formatWhen(report!.at)}</time>
          </span>
        )}
        {number !== undefined && '。'}
        {reason === 'merge_verification_failed'
          ? `合并会话解决冲突后重新验证了相关功能，结论是不通过，没有合并进 ${target}。可以在合并会话里接着发消息让它修好再合，也可以开一条返工会话。`
          : reason === 'merge_needs_user'
            ? `工作已经合进 ${target}，合并时的验证还有项目要你确认。确认没有问题就点${acceptLabel(issue)}，${finish}。`
            : reason === 'verification_needs_user' ? `${checker}，还有项目需要你确认。确认没有问题就点${acceptLabel(issue)}，${finish}。要改就点返工开一条新会话，或者接着发消息。` : passed
          ? `${checker}，结论是通过。确认没有问题就点${acceptLabel(issue)}，${finish}。不满意可以点返工开一条新会话，或者接着发消息让 Agent 再做。`
          : `${checker}，结论是不通过。可以点返工开一条新会话，第一条消息里会带上这次的报告；也可以在这条会话里接着发消息让它改。`}
      </p>
      <div className="mt-3">
        <ReportWords issue={issue} />
      </div>
    </SessionTask>
  );
}

/**
 * The column scrolls to the verification or the Code Review record, which shows the latest one whole
 * (at once under reduced motion).
 */
export function toRecord(event: MouseEvent<HTMLElement>, kind: 'verification' | 'review') {
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  event.currentTarget
    .closest('section[aria-label="Issue"]')
    ?.querySelector(kind === 'review' ? '#review-submissions' : '#verification-submissions')
    ?.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
}

// ---- the end of a turn ----

/** A reply longer than this is folded to its start, and opens on request. */
const FOLD_CHARS = 1600;
const FOLD_LINES = 24;

/**
 * What claude said last, in full, and what the report of the turn handed in (`ReportWords`): done
 * and reporting, or asking in its text. A Reporter that failed says why, over claude's words.
 */
/**
 * A turn that ended and waits for the user (回合结束, 开发完成): what its report handed in, and 回复.
 * 开发完成，等你看 also ends the issue (完成): the session says the work is done. 回合结束 only
 * stopped; 完成 stays in 「⋯」.
 */
function TurnEndTask({ issue, lifecycle }: { issue: Issue; lifecycle: Lifecycle }) {
  const ends = issue.run.attention?.reason === 'development_done';
  return (
    <SessionTask
      issue={issue}
      buttons={['reply']}
      extra={
        <>
          {issue.run.session?.report?.status === 'failed' && <ReportAgain session={issue.run.session} />}
          {ends && (
            <Button variant="secondary" onClick={lifecycle.accept} disabled={lifecycle.pending.end !== undefined}>
              {lifecycle.pending.end === 'done' ? acceptPending(issue) : acceptLabel(issue)}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {issue.run.session?.report?.status === 'failed' && <p className={TEXT}>Reporter 没有回报：{issue.run.session.report.error}</p>}
        <ReportWords issue={issue} />
      </div>
    </SessionTask>
  );
}

/**
 * The artifacts submission of the report (`turn`, newest first), its name and files, as many as the
 * 产物 block shows. 还有 N 个文件 opens the dialog of every artifacts submission of the issue
 * (`list`: all its submissions, as read) there.
 */
export function ReportArtifacts({
  issue,
  turn,
  list,
}: {
  issue: Issue;
  turn: ArtifactSubmission[];
  list: Submission[] | undefined;
}) {
  const [opened, setOpened] = useState<string>();
  const shown = visibleSubmissions(turn);
  return (
    <div data-turn-artifacts className="space-y-3 rounded-md border border-panel-edge bg-card px-4 py-3">
      <p className="text-xs font-bold text-muted-foreground">这一回合交的产物</p>
      {shown.groups.map(({ submission, files, more }) => (
        <SubmissionGroup
          key={submission.id}
          issue={issue}
          submission={submission}
          files={files}
          more={more}
          onMore={() => setOpened(submission.id)}
          bare
        />
      ))}
      {shown.hidden > 0 && (
        <Button variant="secondary" size="sm" onClick={() => setOpened(turn[shown.groups.length]!.id)}>
          这一回合还有 <span className="tabular">{shown.hidden}</span> 批
        </Button>
      )}
      {opened && (
        <AllArtifactsDialog
          issue={issue}
          submissions={artifactSubmissions(list)}
          at={opened}
          onClose={() => setOpened(undefined)}
        />
      )}
    </div>
  );
}

/**
 * What claude said last in the session, in full, straight on the sheet with no frame of its own.
 * Past a screenful it is folded, fading out above a button the width of the sheet that says how
 * long it is and opens it, then closes it again. A path in it (inline code) that names one of
 * `files`, those the report handed in, is a chip that opens the file as its tile does
 * (`pathTarget`); the viewer steps through the files of the report it shows.
 */
function LastWords({ issueId, sessionId, files }: { issueId: string; sessionId: string | undefined; files: FileRef[] }) {
  const timeline = useTimeline(sessionId);
  if (timeline.error) return <ApiFault error={timeline.error} title="读不到会话记录" />;
  if (!timeline.data) return <Reading />;
  const reply = lastReply(timeline.data.items);
  return reply ? <ReplyText issueId={issueId} reply={reply} files={files} /> : <p className={NOTE}>这个回合 Agent 没有留下文字。</p>;
}

function ReplyText({ issueId, reply, files }: { issueId: string; reply: AssistantTextItem; files: FileRef[] }) {
  const [open, setOpen] = useEntryState(`last-words:${reply.id}`, false);
  const long = reply.text.length > FOLD_CHARS || reply.text.split('\n').length > FOLD_LINES;
  const viewable = files.filter(opensInViewer);
  const [viewing, setViewing] = useState<number>();
  const renderInlineCode = (text: string) => {
    const file = pathTarget(text, files);
    return file ? <PathChip issueId={issueId} file={file} text={text} onOpen={(held) => setViewing(viewable.indexOf(held))} /> : null;
  };
  return (
    <div data-last-words>
      <div className={cn('relative', long && !open && 'max-h-96 overflow-hidden')}>
        <div className="md" data-last-reply>
          <LazyMarkdown text={reply.text} renderInlineCode={files.length > 0 ? renderInlineCode : undefined} />
        </div>
        {long && !open && (
          <div
            aria-hidden
            data-fade
            className="pointer-events-none absolute inset-x-0 bottom-0 h-18 bg-linear-to-b from-transparent to-card"
          />
        )}
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="mt-1.5 flex h-10 w-full items-center justify-center gap-1.5 rounded-md border border-panel-edge bg-secondary text-sm font-semibold transition-colors hover:bg-accent"
        >
          {open ? '收起' : '展开全文'}
          {!open && <span className="font-medium text-muted-foreground tabular">（{reply.text.length} 字）</span>}
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      )}
      {viewing !== undefined && viewable[viewing] && (
        <FileDialog
          issueId={issueId}
          files={viewable}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(undefined)}
        />
      )}
    </div>
  );
}

// ---- what the session can do ----

type SessionButton = 'reply' | 'retry';

/** How a session whose process is gone comes back: a message, there is no resume on its own (决定 24). */
const BY_MESSAGE = '点「回复」发一条消息，会话就接着原来的上下文做。';

/**
 * The text of the task and the buttons that act on the session for it, each shown only when the
 * session allows it. 回复 goes to the composer, where a message to a gone session resumes it;
 * retrying happens here, with its outcome printed under the buttons. `lead`: the task's own button, first and primary, the session's
 * secondary after it; `extra` comes last.
 */
/** 新建会话 of the issue column, for a task whose session can only be read (SessionTask). */
const NewSession = createContext<(() => void) | undefined>(undefined);

/**
 * What the user does about the main session: the buttons asked for that the session allows. One that
 * can only be read (`readOnly`) allows no 回复: its words say why, and 新建会话 goes on. `gone`: the
 * task is about a session whose process is gone, which a message brings back; when it cannot be
 * resumed the task says so.
 */
function SessionTask({
  issue,
  buttons,
  gone = false,
  lead,
  extra,
  children,
}: {
  issue: Issue;
  buttons: SessionButton[];
  gone?: boolean;
  lead?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const desk = useDeskActions(issue, issue.run.session);
  const { reply } = useWorkbenchFrame();
  const newSession = useContext(NewSession);
  const { available } = desk;
  const shown = buttons.filter((button) => offered(button, desk));
  const readOnly = issue.run.session ? readOnlyNote(issue, issue.run.session, 'task') : undefined;
  const fresh = readOnly && newSession && (
    <Button variant={lead || shown.length > 0 ? 'secondary' : 'default'} onClick={newSession}>
      新建会话
    </Button>
  );
  return (
    <>
      {children}
      {readOnly && <p data-read-only-note className={NOTE}>{readOnly}</p>}
      {(shown.length > 0 || extra || lead || fresh) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {lead}
          {shown.map((button) =>
            button === 'reply' ? (
              <Button key={button} variant={lead ? 'secondary' : 'default'} onClick={reply}>
                <Reply />
                回复
              </Button>
            ) : (
              <Button key={button} variant="secondary" onClick={desk.start.run} disabled={desk.start.disabled}>
                {desk.start.pending ? '重试中…' : '从头重试'}
              </Button>
            ),
          )}
          {fresh}
          {extra}
        </div>
      )}
      {!readOnly && gone && !shown.includes('retry') && !available.send && (
        <p className={NOTE}>现在不能接着做：这个会话没有可以恢复的记录。</p>
      )}
      {desk.notice && <NoticeLine notice={desk.notice} onDismiss={desk.dismissNotice} />}
    </>
  );
}

function offered(button: SessionButton, desk: DeskActions): boolean {
  const { available } = desk;
  switch (button) {
    case 'reply':
      return available.send;
    case 'retry':
      return available.retry;
  }
}

function Reading() {
  return <div className="h-16 animate-pulse rounded-md bg-muted" aria-label="读取中" />;
}
