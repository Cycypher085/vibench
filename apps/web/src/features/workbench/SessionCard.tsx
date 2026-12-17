import { TurnReportSection } from './TurnReportSection.tsx';
import { lastEndedTurn, reportOfBlock, attemptOnBlock } from '@/lib/turn-report.ts';
import { registerBlocks, turnNumbers } from '@/lib/turns.ts';
import { useNow } from './use-now.ts';
import { cn } from 'cn';
import { FileText, PanelRight } from 'lucide-react';
import { useIssueItems, useTimeline, useTurnReports } from '@/app/queries.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { CardVerdict } from '@/features/submissions/SessionVerification.tsx';
import { CardReview } from '@/features/submissions/SessionReview.tsx';
import type { Issue, Session } from '@/lib/api/types.ts';
import { attentionLamp } from '@/lib/attention.ts';
import { formatFull, formatSpan, formatWhen } from '@/lib/format.ts';
import { agentLabel } from '@/lib/labels.ts';
import { providerLabel } from '@/lib/claude-provider.ts';
import { ClaudeAuthObservation } from '@/features/session/ClaudeAuthObservation.tsx';
import { lastResult, liveTail, summarySentence, waitingText } from '@/lib/session-card.ts';
import { useSessionTitle } from './use-session-title.ts';
import { useSessionRemoval } from './use-session-removal.tsx';
import { useWorkbenchFrame } from './workbench-context.ts';

/** Session facts, its last completed turn, and what currently needs attention. */
export function SessionCard({
  id,
  issue,
  session,
  number,
  onOpen,
}: {
  id: string;
  issue: Issue;
  session: Session;
  /** Its place among the issue's sessions, from 1. */
  number: number;
  onOpen: () => void;
}) {
  const timeline = useTimeline(session.id);
  const reports = useTurnReports(session.id);
  const now = useNow();
  const { selectSession, locate } = useWorkbenchFrame();
  const removal = useSessionRemoval(issue, session, number, () => selectSession(undefined));
  const issueItems = useIssueItems(issue.id).data;
  const held = timeline.data;
  const items = held?.items ?? [];
  // A session without a title goes by its Goal, without either by its first message.
  const { title, known: titleKnown } = useSessionTitle(session);

  const blocks = registerBlocks(items);
  const numbers = turnNumbers(blocks, held?.turnsBefore ?? 0);
  const count = numbers.findLast((n) => n !== undefined) ?? held?.turnsBefore ?? 0;
  const last = lastEndedTurn(blocks, numbers);
  const current = blocks.at(-1);
  const result = last && lastResult(last.block);
  const submissionTurn = (kind: 'review' | 'verification', n?: number) => {
    const applied = reports.data?.find((r) => r.submissions.some((s) => s.kind === kind && s.number === n));
    return applied && numbers[blocks.findIndex((block) => block.at(-1)?.id === applied.turnItemId)];
  };
  const request = items.findLast((item) => item.kind === 'request' && item.state === 'pending');
  const working = session.busy && !session.waitingForUser;
  const currentNumber = count + (numbers.at(-1) === undefined || current === last?.block ? 1 : 0);
  // The summary the session wrote says how it went better than its last turn (M2).
  const sentence = summarySentence(session);
  const tail = session.busy && !session.waitingForUser ? liveTail(items) : undefined;
  const waiting = waitingText(session, items, issueItems);
  // What waits is lit as its row: in the category of what the issue waits for, while it is the main session's.
  const categoryOf = useCategoryOf();
  const waitingLamp =
    issue.run.attention && session.id === issue.run.session?.id ? attentionLamp(issue.run.attention.reason, categoryOf) : 'ask';

  return (
    <section
      id={id}
      aria-label="选中的会话"
      className="col-span-full mt-0.5 mb-3 flex min-w-0 flex-col gap-1 rounded-lg border border-rule bg-secondary px-3.5 py-3"
    >
      {title !== undefined ? (
        // One line in the list, as in the session pane's header; the whole of it on hover.
        <p data-title title={title} className="truncate text-[0.9375rem] leading-snug font-bold">
          {title}
        </p>
      ) : titleKnown ? (
        <p data-title className="text-[0.9375rem] leading-snug text-muted-foreground">
          没有标题
        </p>
      ) : (
        <span aria-label="读取中" className="h-5 w-2/3 animate-pulse rounded-sm bg-muted" />
      )}
      <p className="flex flex-wrap items-baseline gap-x-2.5 text-[0.8125rem] leading-normal text-muted-foreground">
        <span data-configuration className="font-mono text-xs wrap-anywhere">
          {session.agent === 'claude' ? providerLabel(session.provider) : agentLabel(session.agent)} ·{' '}
          {session.model ?? '模型未知'} · Effort {session.effort ?? '未知'}
        </span>
        <span>
          <span className="tabular">{held ? count : '…'}</span> 个回合
        </span>
      </p>
      {session.agent === 'claude' && session.authMismatch && (
        <ClaudeAuthObservation authSource={session.authSource} authMismatch />
      )}
      {sentence !== undefined ? (
        <p data-summary className="flex min-w-0 items-center gap-2 text-[0.8125rem] leading-snug">
          <FileText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-bold">总结</span>
          <span className="min-w-0 truncate">{sentence}</span>
        </p>
      ) : null}
      {session.source === 'review' && (
        <CardReview session={session} turn={submissionTurn('review', session.review?.number)} />
      )}
      {(session.source === 'verification' || session.verification !== null) && (
        <CardVerdict
          issue={issue}
          session={session}
          turn={submissionTurn('verification', session.verification?.number)}
        />
      )}
      {last ? (
        <div data-last-turn className="mt-1 space-y-1 rounded-md border border-rule bg-card px-2.5 py-2">
          <button
            type="button"
            onClick={() => locate({ sessionId: session.id, itemId: last.block[0]!.id })}
            className="flex min-h-10 w-full flex-wrap items-center justify-between gap-1 text-left text-xs sm:min-h-6"
          >
            <span className="font-bold">
              {working || waiting ? '上一回合' : '最后一回合'} · 回合 {last.number} ·{' '}
              <time dateTime={last.end.createdAt} title={formatFull(last.end.createdAt)}>
                {formatWhen(last.end.createdAt)}
              </time>
            </span>
            <span className="font-semibold underline underline-offset-2">
              <span className="hidden sm:inline">在会话栏看</span>
              <span className="sm:hidden">去看</span> ↗
            </span>
          </button>
          <Result result={result} read failed={false} compact={working} />
          <TurnReportSection
            issue={issue}
            session={session}
            report={reportOfBlock(reports.data ?? [], last.block)}
            attempt={attemptOnBlock(session, last.block)}
          />
        </div>
      ) : (
        <Result result={undefined} read={!!held} failed={!!timeline.error} />
      )}
      {reports.error && <span className="text-xs text-danger-ink">读不到回合回报</span>}
      {(working || waiting) && (
        <div className="mt-1 space-y-1 border-t-2 border-panel-edge pt-2">
          <span className="text-xs font-bold text-muted-foreground">现在</span>
          {working && (
            <p className="flex items-center gap-2 text-[0.8125rem]">
              <Lamp tone="work" size="sm" breathe />
              <strong>回合 {currentNumber} 进行中</strong>
              {current && current !== last?.block && current[0] && formatSpan(now - Date.parse(current[0].createdAt))}
            </p>
          )}
          {tail && (
            <p data-tail className="flex min-w-0 items-center gap-2 text-[0.8125rem] leading-snug">
              {tail.kind === 'tool' ? (
                <span className="min-w-0 truncate font-mono text-xs">
                  <span className="font-bold">{tail.name}</span>{' '}
                  <span className="text-muted-foreground">{tail.summary}</span>
                </span>
              ) : (
                <span className="min-w-0 truncate">{tail.text}</span>
              )}
            </p>
          )}
          {waiting && (
            <p data-waiting className="flex items-center gap-2 text-[0.8125rem] leading-snug font-bold">
              <Lamp tone={waitingLamp} size="sm" />
              {waiting}
              {session.waitingForUser === 'question' && request && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  onClick={() => locate({ sessionId: session.id, itemId: request.id })}
                >
                  去回答
                </Button>
              )}
            </p>
          )}
        </div>
      )}
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="xs"
          onClick={onOpen}
          aria-label={`在会话栏打开 #${number} ${session.name}`}
          className="-ml-2 text-[0.8125rem]"
        >
          <PanelRight className="size-4" />
          在会话栏打开
        </Button>
        {removal.trigger}
      </div>
      {removal.feedback}
    </section>
  );
}

/** How the last turn that is over ended, with the start of claude's last words in it. */
function Result({
  result,
  read,
  failed,
  compact,
}: {
  compact?: boolean;
  result: ReturnType<typeof lastResult>;
  read: boolean;
  failed: boolean;
}) {
  if (failed && !read) return <span className="text-[0.8125rem] text-muted-foreground">读不到会话记录</span>;
  if (!read) return null;
  if (!result) return <span className="text-[0.8125rem] text-muted-foreground">还没有回合结束</span>;
  return (
    <span data-result className="flex min-w-0 items-center gap-2 text-[0.8125rem] leading-snug">
      <Lamp tone={result.tone} size="sm" />
      <span className={cn('shrink-0 font-bold', result.tone === 'fault' && 'text-danger-ink')}>{result.label}</span>
      {result.words && <span className={cn('min-w-0', compact ? 'truncate' : 'line-clamp-2')}>{result.words}</span>}
    </span>
  );
}
