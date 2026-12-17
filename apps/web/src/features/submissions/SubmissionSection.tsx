import { cn } from 'cn';
import { ChevronDown, ClipboardCheck, FileSearch, PanelRight } from 'lucide-react';
import { useEntryState } from '@/app/entry-memory.ts';
import { useActivities, useFileText, useSubmissions } from '@/app/queries.ts';
import { LazyMarkdown } from '@/components/LazyMarkdown.tsx';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { IssueSection } from '@/features/workbench/IssueSection.tsx';
import { useWorkbenchFrame } from '@/features/workbench/workbench-context.ts';
import type { VerificationSubmission, FileRef, Issue, ReviewSubmission } from '@/lib/api/types.ts';
import { formatFull, formatWhen } from '@/lib/format.ts';
import { blockNotes } from '@/lib/issue-blocks.ts';
import { pastNeedsUser, submittedAny, voided } from '@/lib/submissions.ts';
import { issueSessions } from '@/lib/session-state.ts';
import { FileGrid } from '@/features/files/FileViewer.tsx';
import { VerdictTag } from './verdict.tsx';

/** How each record is named, marked and said, by the kind of what was submitted. */
const KINDS = {
  verification: { id: 'verification-submissions', title: '验证记录', mark: <ClipboardCheck />, what: '验证' },
  review: { id: 'review-submissions', title: 'Code Review 记录', mark: <FileSearch />, what: 'Code Review' },
} as const;

type Kind = keyof typeof KINDS;
/** One submission of either kind: a review has no verdict and is never voided. */
type Shown = VerificationSubmission | ReviewSubmission;

/**
 * A record of what the issue's sessions submitted, a block of the issue column before the issue's
 * details: 验证记录 (M3「验收记录」), every verification, and after it Code Review 记录 (follow-up PRD
 * 「显示」), every Code Review. One tab each (第 1 次, 第 2 次…, at the top of its sheet), the latest
 * shown unless the user picks another. A tab shows its submission whole: the verdict, when it came,
 * the report and every evidence file, and at its foot the session that submitted it (打开这条会话
 * opens it in the session pane). A review has no verdict: nothing of it is coloured. The numbers
 * count by the issue and the kind, whichever session submitted them. A verification voided (its turn
 * failed or was interrupted, or new instructions came first) stays, marked 未生效: its verdict never
 * took effect. The issue has none until one of its sessions has submitted (`Session.verification`,
 * `Session.review`) or its activity says one was (a voided one is on no session): no block then, and
 * nothing read. The issue's submissions are read again when one is submitted or a session's latest
 * one changes (sync). A verification plan from before Reporter stays readable.
 */
export function SubmissionSection({ issue, kind }: { issue: Issue; kind: Kind }) {
  const activities = useActivities(issue.id).data;
  const submitted = submittedAny(issueSessions(issue), activities, kind);
  const list = useSubmissions(issue.id, submitted);
  const shown = list.data?.filter((submission): submission is Shown => submission.kind === kind);
  const looks = KINDS[kind];
  if (!submitted || shown?.length === 0) return null;
  return (
    <IssueSection
      id={looks.id}
      title={looks.title}
      mark={looks.mark}
      note={shown && <span className="tabular">共 {shown.length} 次</span>}
      block={{ key: kind, note: shown && blockNotes.times(shown.length) }}
    >
      {list.error ? (
        <ApiFault error={list.error} title={`读不到${kind === 'review' ? ' ' : ''}${looks.title}`}>
          <Button variant="secondary" onClick={() => void list.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      ) : !shown ? (
        <div aria-label="读取中" className="h-40 animate-pulse rounded-lg bg-muted" />
      ) : (
        <Submissions issue={issue} kind={kind} submissions={shown} />
      )}
    </IssueSection>
  );
}

function Submissions({ issue, kind, submissions }: { issue: Issue; kind: Kind; submissions: Shown[] }) {
  // The number the user picked, kept for the history entry; 0 (numbers start at 1): none, the latest, whichever that is now.
  const [picked, setPicked] = useEntryState(`submission-tab:${kind}:${issue.id}`, 0);
  const shown = submissions.find((submission) => submission.number === picked) ?? submissions.at(-1)!;
  return (
    <>
      {submissions.length > 1 && (
        <div
          role="tablist"
          aria-label={kind === 'review' ? '第几次 Code Review' : '第几次验证'}
          className="mb-4 flex max-w-full overflow-x-auto"
        >
          <div className="flex rounded-md border border-input bg-secondary">
            {submissions.map((submission) => {
              const current = submission === shown;
              return (
                <button
                  key={submission.number}
                  type="button"
                  role="tab"
                  aria-selected={current}
                  aria-controls={`${kind}-submission`}
                  onClick={() => setPicked(submission.number)}
                  className={cn(
                    'flex h-10 shrink-0 items-center border-l border-input px-3 text-sm font-semibold whitespace-nowrap tabular transition-colors duration-150 ease-out outline-none first:border-l-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                    current ? 'pressed-in' : 'text-foreground hover:bg-card',
                  )}
                >
                  第 {submission.number} 次
                  {isVoided(submission) && <span className="ml-1.5 text-xs font-normal opacity-80">未生效</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <SubmissionView key={shown.number} issue={issue} kind={kind} submission={shown} />
    </>
  );
}

/** A verification voided; a review is never. */
function isVoided(submission: Shown): boolean {
  return submission.kind === 'verification' && voided(submission);
}

/** One submission whole: its verdict (a verification's) and when, the report and the files, and who submitted it. */
function SubmissionView({ issue, kind, submission }: { issue: Issue; kind: Kind; submission: Shown }) {
  const { showSession } = useWorkbenchFrame();
  const sessions = issueSessions(issue);
  const index = sessions.findIndex((session) => session.id === submission.sessionId);
  const session = sessions[index];
  const what = KINDS[kind].what;
  const voidedOne = isVoided(submission);
  const submittedAt = submission.submittedAt;
  return (
    <div
      id={`${kind}-submission`}
      role="tabpanel"
      aria-label={`第 ${submission.number} 次`}
      data-number={submission.number}
      data-voided={voidedOne || undefined}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.8125rem]">
        {/* Voided, the verdict is only what was submitted: its colour stays, faded. A 待你确认 the issue
            no longer waits for is grey (pastNeedsUser). */}
        {submission.kind === 'verification' && (
          <VerdictTag
            verdict={submission.verdict}
            past={pastNeedsUser(issue, submission)}
            className={cn(voidedOne && 'opacity-55')}
          />
        )}
        {voidedOne && (
          <span
            data-voided-mark
            className="rounded-sm border border-current px-1 text-[0.6875rem] leading-4 font-bold text-muted-foreground"
          >
            未生效
          </span>
        )}
        {/* A merge session's verification after its conflicts (To Merge plan「合并结果和自动完成」). */}
        {kind === 'verification' && session?.source === 'merge' && (
          <span
            data-merge-check
            className="rounded-sm border border-current px-1 text-[0.6875rem] leading-4 font-bold"
          >
            合并时的验证
          </span>
        )}
        <span className="font-bold">
          第 {submission.number} 次{kind === 'review' ? ' ' : ''}
          {what}
        </span>
        <span className="text-muted-foreground">
          交于{' '}
          <time dateTime={submittedAt} title={formatFull(submittedAt)} className="font-mono text-xs tabular">
            {formatWhen(submittedAt)}
          </time>
        </span>
      </div>
      {submission.kind === 'verification' && voidedOne && (
        <p data-voided-note className="mt-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
          这个结论没有生效：交它的回合出错或被打断了，或者之后又发了新的指示。Issue
          的状态没有因为它改变，报告和证据照样留在这里。
          {submission.invalidatedAt && (
            <>
              {' '}
              作废于{' '}
              <time
                dateTime={submission.invalidatedAt}
                title={formatFull(submission.invalidatedAt)}
                className="font-mono text-xs tabular"
              >
                {formatWhen(submission.invalidatedAt)}
              </time>
              。
            </>
          )}
        </p>
      )}
      <div className="mt-3 space-y-3">
        {submission.kind === 'verification' && submission.verificationPlan && (
          <Report
            key={submission.verificationPlan.id}
            issueId={issue.id}
            report={submission.verificationPlan}
            what={what}
            fold="short"
            document="plan"
            keep={`report:${submission.verificationPlan.id}`}
          />
        )}
        <Conclusion
          conclusion={submission.conclusion}
          confirmItems={submission.kind === 'verification' ? submission.confirmItems : []}
        />
        {submission.report && (
          <Report issueId={issue.id} report={submission.report} what={what} keep={`report:${submission.report.id}`} />
        )}
        {(
          <div className="space-y-1.5">
            <p className="text-xs font-bold">
              证据{' '}
              <span className="font-normal text-muted-foreground tabular">{submission.files.length} 个</span>
            </p>
            {submission.files.length > 0 ? (
              <FileGrid issueId={issue.id} files={submission.files} label="证据" />
            ) : (
              <p className="text-[0.8125rem] text-muted-foreground">{submission.report ? '这一次只交了报告，没有证据。' : '这一次没有证据。'}</p>
            )}
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule pt-3">
        <p className="min-w-0 flex-1 text-[0.8125rem] text-muted-foreground">
          由会话{' '}
          {session ? (
            <span className="font-mono text-xs text-foreground">
              <span className="tabular opacity-80">#{index + 1}</span> <span className="font-bold">{session.name}</span>
            </span>
          ) : (
            <span className="font-mono text-xs">{submission.sessionId}</span>
          )}{' '}
          交上
        </p>
        {session && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`在会话栏打开 #${index + 1} ${session.name}`}
            onClick={() => showSession(session.id)}
          >
            <PanelRight />
            打开这条会话
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * How long a report is shown before it folds, by where: in the verification record (`long`), or at the
 * top of the session pane, which keeps room for the register (`short`).
 */
const FOLD = {
  long: { lines: 24, height: 'max-h-96' },
  short: { lines: 8, height: 'max-h-40' },
};

/**
 * The report as claude's prose, the whole of it; a long one folded until opened. `what`: whose report, 验证 or Code Review.
 * `keep`: what to call its opening in the history entry's memory (`useEntryState`); none, it is not kept.
 */
export function Report({
  issueId,
  report,
  fold = 'long',
  what = '验证',
  document = 'report',
  keep,
}: {
  issueId: string;
  report: FileRef;
  fold?: keyof typeof FOLD;
  what?: string;
  document?: 'plan' | 'report';
  keep?: string;
}) {
  const content = useFileText(issueId, report);
  const [open, setOpen] = useEntryState(keep, false);
  const text = content.data?.text;
  const folds = text !== undefined && text.split('\n').length > FOLD[fold].lines;
  const label = document === 'plan' ? '验证方案' : '报告';
  return (
    <div
      data-report={document === 'report' || undefined}
      data-plan={document === 'plan' || undefined}
      className="space-y-1"
    >
      <p className="flex items-center gap-1.5 text-xs">
        <ClipboardCheck aria-hidden className="size-3.5 text-muted-foreground" />
        <span className="font-bold">{label}</span>
        <span className="font-mono text-muted-foreground">{report.name}</span>
      </p>
      {content.error ? (
        <ApiFault
          error={content.error}
          title={document === 'plan' ? '读不到这次验证的方案' : `读不到这次${what === '验证' ? '' : ' '}${what}的报告`}
        >
          <Button variant="secondary" onClick={() => void content.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      ) : text === undefined ? (
        <div aria-label="读取中" className="h-24 animate-pulse rounded-md bg-muted" />
      ) : (
        <>
          <div className={cn('md', folds && !open && [FOLD[fold].height, 'overflow-hidden'])}>
            <LazyMarkdown text={text} />
          </div>
          {folds && (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              className="-mx-1.5 flex h-9 items-center gap-1 rounded-sm px-1.5 text-[0.8125rem] font-semibold text-muted-foreground transition-colors hover:bg-accent"
            >
              {open ? `收起${label}` : '展开全文'}
              <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** The conclusion stays readable even when the submission holds only screenshots. */
export function Conclusion({ conclusion, confirmItems = [] }: { conclusion: string | null; confirmItems?: string[] }) {
  return <>
    {conclusion && <p data-report-conclusion className="text-[0.9375rem] leading-relaxed whitespace-pre-wrap wrap-anywhere">{conclusion}</p>}
    {confirmItems.length > 0 && <ul aria-label="待你确认的项目" className="list-disc space-y-1 pl-5 text-[0.9375rem] leading-relaxed">{confirmItems.map((item, index) => <li key={index} className="whitespace-pre-wrap wrap-anywhere">{item}</li>)}</ul>}
  </>;
}
