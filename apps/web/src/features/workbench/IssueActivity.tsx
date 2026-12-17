import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { ArrowUp, Bot, ChevronDown, ChevronRight, List, LocateFixed, MessagesSquare, Server } from 'lucide-react';
import { type ReactNode, type Ref, useId } from 'react';
import { useEntryState } from '@/app/entry-memory.ts';
import { Link } from 'react-router';
import { useActivities, useDevices } from '@/app/queries.ts';
import { api } from '@/app/runtime.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { LazyMarkdown } from '@/components/LazyMarkdown.tsx';
import { ApiFault, Lamp, Plate, SignalMark, VersionMark } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Mark, NOTE, OwnWords } from '@/features/timeline/QuestionParts.tsx';
import {
  type Actor,
  type ActivityAttention,
  type ActivityContent,
  type ActivityDisplay,
  type ActivityItemTarget,
  type ActivityQuestionRow,
  type RestartCycle,
  activityTimeline,
  actorName,
  actorOf,
  deedOf,
  gistOf,
  isFault,
  namesSession,
  plainPreview,
  questionRow,
  shapeOf,
  waitingVerb,
} from '@/lib/activities.ts';
import type { Timeline } from '@/lib/timeline.ts';
import type { Issue, RequestItem, Session } from '@/lib/api/types.ts';
import { categoryPaint } from '@/lib/attention.ts';
import { dayLabel, formatClock, formatFull, formatSpan } from '@/lib/format.ts';
import { blockNotes } from '@/lib/issue-blocks.ts';
import { versionLabel } from '@/lib/plan-review.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { questionClosure } from '@/lib/question.ts';
import { activityQuestionActions } from '@/lib/request-place.ts';
import { issueSessions } from '@/lib/session-state.ts';
import { type SignalPaint, slotClass } from '@/lib/signal-scheme.ts';
import { IssueCommentComposer, type IssueCommentEntry } from './IssueCommentComposer.tsx';
import { IssueSection } from './IssueSection.tsx';
import { scrollToPending } from './PendingAction.tsx';
import { useWorkbenchFrame } from './workbench-context.ts';

/**
 * The issue's activity (动态): what happened to it, newest first, as Trello shows a card's
 * activity. Each event opens with who did it, as a small square, and a sentence of what they did
 * (你 修改了标题, Agent 问了你 2 个问题), its session and when. What was said between the user and
 * the agent, and faults, are cards under that line; everything else is the line and a note of what
 * it changed. The events stand on the enamel under a seam, not on a sheet like the blocks above,
 * since they are to be looked up, not handled; and apart from the session pane's ruled register: no
 * track, no time column, no days ruled apart. What still waits on the user is said once already,
 * in 待你处理 at the top of the column: here it is its opening line and one line that leads up
 * there. 隐藏细节 leaves only the cards, remembered in this browser. What it says comes from the
 * server's snapshots and live state (`lib/activities.ts`); an issue created before the activity
 * was kept says so at the end, once read.
 */
export function IssueActivity({ issue, commentEntry }: { issue: Issue; commentEntry: Ref<IssueCommentEntry> }) {
  const activities = useActivities(issue.id);
  const { activityDetailsHidden, setActivityDetailsHidden } = useWorkbenchFrame();
  const devices = useDevices().data;
  // With the issue's sessions, the verification the server started is told from a session the user started,
  // and a resume the server could not do names the device of its session.
  const timeline = activities.data && activityTimeline(activities.data, issueSessions(issue), devices);
  return (
    <IssueSection
      title="动态"
      mark={<List />}
      note={timeline && <span className="tabular">{timeline.entries.length} 条</span>}
      block={{ key: 'activity', note: timeline && blockNotes.rows(timeline.entries.length) }}
      aside={
        timeline && (
          // The label says what pressing it does; it is not a pressed/unpressed toggle, whose label would stay.
          <Button variant="secondary" size="xs" onClick={() => setActivityDetailsHidden(!activityDetailsHidden)}>
            {activityDetailsHidden ? '显示细节' : '隐藏细节'}
          </Button>
        )
      }
      look="history"
    >
      <IssueCommentComposer key={issue.id} issueId={issue.id} ref={commentEntry} />
      {activities.error !== null && (
        <div className="mb-3">
          <ApiFault error={activities.error} title={timeline ? '没读到最新的动态' : '读不到这个 Issue 的动态'}>
            <Button variant="secondary" size="sm" onClick={() => void activities.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        </div>
      )}
      {timeline ? (
        <Stream
          issue={issue}
          entries={timeline.entries}
          earlierNotice={timeline.earlierNotice}
          detailsHidden={activityDetailsHidden}
        />
      ) : (
        activities.error === null && <CardsSkeleton />
      )}
    </IssueSection>
  );
}

type Shape = 'said' | 'line' | 'waiting';

/** The events, newest first; with the details hidden, the lines are left out and counted at the end. */
function Stream({
  issue,
  entries,
  earlierNotice,
  detailsHidden,
}: {
  issue: Issue;
  entries: ActivityDisplay[];
  earlierNotice: string | null;
  detailsHidden: boolean;
}) {
  const sessions = issueSessions(issue);
  const categoryOf = useCategoryOf();
  // The waiting line is drawn only while the issue waits: in the colour of 待你处理 above it.
  const waitingPaint = categoryPaint(issue.run.attention ? categoryOf(issue.run.attention.reason) : undefined);
  const drawn = entries.map((entry) => ({ entry, shape: shapeIn(entry, issue) }));
  const shown = detailsHidden ? drawn.filter(({ shape }) => shape !== 'line') : drawn;
  const left = drawn.length - shown.length;
  return (
    <ol aria-label="Issue 的动态，新的在上" className="space-y-3.5">
      {shown.map(({ entry, shape }) => {
        const session = sessionLabel(entry, sessions);
        if (shape === 'waiting') return <WaitingLine key={entry.id} entry={entry} session={session} paint={waitingPaint} />;
        const Drawn = shape === 'said' ? SaidCard : ActionLine;
        return <Drawn key={entry.id} entry={entry} issue={issue} sessions={sessions} session={session} />;
      })}
      {left > 0 && <li className={cn(NOTE, 'pl-[1.875rem]')}>另有 {left} 条细节没有显示</li>}
      {earlierNotice && <li className={cn(NOTE, 'pl-[1.875rem]')}>{earlierNotice}</li>}
    </ol>
  );
}

/**
 * What still waits on the user while the issue says so (its 待你处理 is there) is one line leading up
 * to it; once handled, or when the issue no longer waits, it is drawn as what it is.
 */
function shapeIn(entry: ActivityDisplay, issue: Issue): Shape {
  return entry.attention?.state === 'waiting' && issue.run.attention ? 'waiting' : shapeOf(entry);
}

/** The session an event is in, as the session pane names it. */
function sessionLabel(entry: ActivityDisplay, sessions: Session[]): string | undefined {
  const target = entry.sessionTarget;
  const index = target ? sessions.findIndex((session) => session.id === target.sessionId) : -1;
  return index < 0 ? undefined : sessionName(sessions, index);
}

function sessionName(sessions: Session[], index: number): string {
  return `会话 ${index + 1} · ${sessions[index]!.name}`;
}

/** One event: who did it on the left, the rest beside it. */
function Row({ entry, shape, children }: { entry: ActivityDisplay; shape: Shape; children: ReactNode }) {
  return (
    <li
      data-activity-id={entry.id}
      data-activity-kind={entry.kind}
      data-shape={shape}
      className="grid grid-cols-[1.25rem_1fr] gap-x-2.5"
    >
      <ActorMark actor={actorOf(entry)} className="mt-px" />
      <div className="min-w-0">{children}</div>
    </li>
  );
}

/**
 * Who did it and what, then the session it is in (left out when the sentence says it), when, and
 * whatever marks the wait it caused.
 */
function Opening({
  entry,
  session,
  children,
}: {
  entry: ActivityDisplay;
  session: string | undefined;
  children?: ReactNode;
}) {
  return (
    <p className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.8125rem] leading-5">
      <span data-sentence>
        <span className="font-bold">{actorName(entry, session)}</span> {deedOf(entry, session)}
      </span>
      {session && !namesSession(entry) && <span className="text-xs text-muted-foreground">{session}</span>}
      <When at={entry.at} />
      {children}
    </p>
  );
}

/** The wait an event caused, after its opening: the waiting lamp and 等你 while it waits, how long it waited once handled. */
function WaitMarks({ entry }: { entry: ActivityDisplay }) {
  if (!entry.attention) return null;
  return (
    <>
      {entry.attention.state === 'waiting' && <Lamp tone="ask" size="sm" label="等你" />}
      <AttentionMark attention={entry.attention} />
    </>
  );
}

const CARD = 'rounded-lg border border-panel-edge bg-card';

/** A card's ground: the fault ground for a fault, the pending tint while it waits on the user. */
function cardTone(entry: ActivityDisplay): string {
  if (isFault(entry)) return 'border-[color-mix(in_oklch,var(--danger)_45%,transparent)] bg-danger-ground';
  if (entry.attention?.state === 'waiting') return 'border-foreground bg-accent';
  return '';
}

/** Something said (or a fault): its opening, then what was said on a card, as Trello shows a comment. */
function SaidCard({
  entry,
  issue,
  sessions,
  session,
}: {
  entry: ActivityDisplay;
  issue: Issue;
  sessions: Session[];
  session: string | undefined;
}) {
  return (
    <Row entry={entry} shape="said">
      <Opening entry={entry} session={session}>
        <WaitMarks entry={entry} />
      </Opening>
      <div className={cn(CARD, 'mt-1.5 px-3 pt-2 pb-1.5', cardTone(entry))}>
        {entry.content.type === 'question' && entry.content.state === 'cancelled' && entry.sessionTarget ? (
          <ClosedQuestionBody
            entry={entry}
            issue={issue}
            sessions={sessions}
            sessionId={entry.sessionTarget.sessionId}
            content={entry.content}
          />
        ) : (
          <EventBody entry={entry} issue={issue} sessions={sessions} />
        )}
      </div>
    </Row>
  );
}

/** The activity carries the state but only the request tells who closed it. */
function ClosedQuestionBody({
  entry,
  issue,
  sessions,
  sessionId,
  content,
}: {
  entry: ActivityDisplay;
  issue: Issue;
  sessions: Session[];
  sessionId: string;
  content: Extract<ActivityContent, { type: 'question' }>;
}) {
  const { requestId } = content;
  const { data } = useQuery({
    queryKey: queryKeys.request(sessionId, requestId),
    queryFn: ({ client }) => {
      const timeline = client.getQueryData<Timeline>(queryKeys.timeline(sessionId));
      const local = timeline?.items.find(
        (item): item is RequestItem =>
          item.kind === 'request' && item.state === 'cancelled' && (item as RequestItem).requestId === requestId,
      );
      return local ?? api.getRequest(sessionId, requestId);
    },
    staleTime: (query) => (query.state.data?.state === 'cancelled' ? Infinity : 0),
  });
  const label = data?.state === 'cancelled' ? questionClosure(data.closedReason).plate : undefined;
  const rows = content.rows.map((row) => questionRow(row, content.state, label));
  return <EventBody entry={{ ...entry, content: { ...content, rows } }} issue={issue} sessions={sessions} />;
}

/** Not something said: its opening, one note of what it changed, and where it leads. */
function ActionLine({
  entry,
  issue,
  sessions,
  session,
}: {
  entry: ActivityDisplay;
  issue: Issue;
  sessions: Session[];
  session: string | undefined;
}) {
  const gist = gistOf(entry);
  const unknown = entry.content.type === 'unknown';
  return (
    <Row entry={entry} shape="line">
      <Opening entry={entry} session={session}>
        <WaitMarks entry={entry} />
      </Opening>
      {(gist !== '' || unknown) && (
        <p data-gist className="flex items-center gap-2 text-[0.8125rem] leading-5 text-muted-foreground">
          {unknown && <Plate tone="unknown">未知事件</Plate>}
          <span className="line-clamp-2 min-w-0 wrap-anywhere">{gist}</span>
        </p>
      )}
      <EventBody entry={entry} issue={issue} sessions={sessions} body={null} />
    </Row>
  );
}

/**
 * Something that waits on the user, whose content and the way to answer it are in 待你处理 at the
 * top of the column: here only who brought it and when, and one line that takes the user up there.
 */
function WaitingLine({ entry, session, paint }: { entry: ActivityDisplay; session: string | undefined; paint: SignalPaint }) {
  const verb = waitingVerb(entry.kind);
  return (
    <Row entry={entry} shape="waiting">
      <Opening entry={entry} session={session} />
      <button
        type="button"
        onClick={scrollToPending}
        aria-label={`等你${verb}，在上方「待你处理」里${verb}`}
        className={cn(
          CARD,
          // The colour of 待你处理, which it leads up to.
          slotClass(paint),
          'mt-1.5 flex w-full items-center gap-2 border-s-edge bg-s-ground px-3 py-2 text-left text-[0.8125rem] leading-5 transition-colors outline-none hover:bg-[color-mix(in_oklch,var(--s-edge)_22%,var(--s-ground))] focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <SignalMark slot={paint} />
        <span className="font-bold">等你{verb}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">在上方「待你处理」里{verb}</span>
        <ArrowUp aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
    </Row>
  );
}

/**
 * Who did it, as a small square with 2px corners: the user's black one (their marker on the
 * register), the agent's on paper, the system's on worn enamel. Never a circle: on this panel a
 * circle is a lamp.
 */
function ActorMark({ actor, className }: { actor: Actor; className?: string }) {
  const base = 'grid size-5 shrink-0 place-items-center rounded-[2px]';
  if (actor === 'you') {
    return (
      <span
        aria-hidden
        data-actor={actor}
        className={cn(base, 'bg-plate text-[0.6875rem] font-bold text-plate-ink', className)}
      >
        你
      </span>
    );
  }
  if (actor === 'agent') {
    return (
      <span
        aria-hidden
        data-actor={actor}
        className={cn(base, 'border border-input bg-secondary text-foreground', className)}
      >
        <Bot className="size-3.5" />
      </span>
    );
  }
  return (
    <span aria-hidden data-actor={actor} className={cn(base, 'bg-muted text-muted-foreground', className)}>
      <Server className="size-3" />
    </span>
  );
}

/** When, as a day and a clock: 今天 22:16, 昨天 20:57, 10月12日 09:03; the whole time on hover. */
function When({ at }: { at: string }) {
  return (
    <time dateTime={at} title={formatFull(at)} className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
      {dayLabel(new Date(at))} <span className="font-mono tabular">{formatClock(at)}</span>
    </time>
  );
}

/**
 * What an event says and where it leads: its content (none for a line, whose note says it), the
 * notes the server added, the rest of it opened on request, review its plan, find it in its
 * session. Always shown, never behind a hover.
 */
function EventBody({
  entry,
  issue,
  sessions,
  body,
}: {
  entry: ActivityDisplay;
  issue: Issue;
  sessions: Session[];
  /** In place of the content; null for none. */
  body?: ReactNode;
}) {
  const [open, setOpen] = useEntryState(`activity:${entry.id}`, false);
  const detailId = useId();
  const opens = expansion(entry.content);
  return (
    <>
      {body !== undefined ? body : <Content content={entry.content} open={open} />}
      {entry.comment !== null && <CommentText text={entry.comment} className="mt-1.5 first:mt-0.5" />}
      {entry.notes.map((note) => (
        <p key={note.origin} className={cn(NOTE, 'mt-1')}>
          {note.text}
        </p>
      ))}
      {opens && open && (
        <div id={detailId} className="@container mt-2">
          <Detail content={entry.content} />
        </div>
      )}
      <EventActions
        entry={entry}
        issue={issue}
        sessions={sessions}
        expand={
          opens && (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls={detailId}
              aria-label={`${open ? '收起' : opens}：${entry.title}`}
              className={ACTION}
            >
              {open ? '收起' : opens}
              <ChevronDown aria-hidden className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
            </button>
          )
        }
      />
    </>
  );
}

const ACTION =
  '-my-0.5 flex h-8 items-center gap-1 rounded-sm px-1.5 text-[0.8125rem] text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';

/** 等你 while it waits; how long it waited once handled; 已搁置 when shelved; anything else as it came. */
function AttentionMark({ attention }: { attention: ActivityAttention }) {
  if (attention.state === 'waiting') return <Plate>等你</Plate>;
  if (attention.state === 'shelved') return <Plate tone="faint">已搁置</Plate>;
  if (attention.state === 'handled') {
    return (
      <span className="text-xs text-muted-foreground" aria-label={attention.label}>
        等了{attention.durationMs! < 60_000 ? '' : ' '}
        <span className="font-mono tabular">{formatSpan(attention.durationMs!)}</span>
      </span>
    );
  }
  return <Plate tone="unknown">{attention.label}</Plate>;
}

/** A comment as written, whole: no Markdown marks taken off, the line breaks kept. */
function CommentText({ text, className }: { text: string; className?: string }) {
  return (
    <p data-comment className={cn('text-[0.9375rem] leading-relaxed wrap-anywhere whitespace-pre-wrap', className)}>
      {text}
    </p>
  );
}

/** What an agent wrote, exactly as written, as plain text: OwnWords without the user's tint. */
function AgentWords({ children }: { children: string }) {
  return <p className="mt-1 text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap">{children}</p>;
}

/** What a card says at a glance. */
function Content({ content, open }: { content: ActivityContent; open: boolean }) {
  switch (content.type) {
    case 'created':
      return <p className="mt-0.5 text-[0.9375rem] leading-snug font-semibold wrap-anywhere">{content.title}</p>;
    case 'edited':
      return (
        <ul className="mt-0.5 space-y-0.5 text-[0.8125rem] leading-relaxed">
          {content.changes.map((change, index) => (
            <li key={index} className="wrap-anywhere">
              {change.summary}
            </li>
          ))}
        </ul>
      );
    case 'session_started':
      return (
        <div className="mt-0.5 text-[0.8125rem] leading-relaxed">
          <p>
            <span className="font-semibold">
              {content.sessionName} · {content.triggerLabel}
            </span>
            <span className="text-muted-foreground"> · {content.configuration.label}</span>
          </p>
          {content.text !== undefined && (
            <p className="mt-1 line-clamp-3 break-words whitespace-pre-wrap">
              <span className="text-xs font-bold tracking-[0.08em]">你 </span>
              {content.text}
            </p>
          )}
        </div>
      );
    case 'question':
      return (
        <>
          {content.reply && <div className="mb-2"><TextContent content={content.reply} open={open} /></div>}
          <QuestionRows rows={content.rows} count={content.count} />
        </>
      );
    case 'plan_version':
      return (
        <div className="mt-0.5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] leading-snug font-semibold">
            <VersionMark>{versionLabel(content.version)}</VersionMark>
            <span className="min-w-0 wrap-anywhere">{content.title ?? '没有标题的 plan'}</span>
          </p>
          <p className="mt-0.5 text-[0.8125rem] font-semibold">{content.result}</p>
          {content.commentExcerpt !== undefined && !open && (
            <p className={cn(NOTE, 'line-clamp-2 whitespace-pre-wrap')}>
              整体意见：{content.commentExcerpt}
              {content.comment!.length > content.commentExcerpt.length && '…'}
            </p>
          )}
        </div>
      );
    case 'plan_executed':
      return (
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] leading-relaxed">
          <span className="flex items-center gap-1.5 font-semibold">
            执行 <VersionMark>{versionLabel(content.version)}</VersionMark>
          </span>
          <span className="text-muted-foreground">{content.configuration.label}</span>
        </p>
      );
    case 'text':
      return <TextContent content={content} open={open} />;
    case 'interrupt':
      return content.error === undefined ? (
        <p className={cn(NOTE, 'mt-0.5')}>你打断了正在进行的回合</p>
      ) : (
        <div className="mt-0.5">
          <p className="text-[0.8125rem] font-bold text-danger-ink">你按了打断，没有成功</p>
          <pre className="mt-1 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-danger-ink">
            {content.error}
          </pre>
        </div>
      );
    case 'error':
      return (
        <pre className="mt-0.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-danger-ink">
          {content.firstLine}
        </pre>
      );
    case 'session_interrupted':
      return <p className={cn(NOTE, 'mt-0.5')}>{content.reason}</p>;
    case 'shelved':
      return <p className={cn(NOTE, 'mt-0.5')}>搁置时在等：{content.reasonLabel}</p>;
    case 'usage_limit':
      return (
        <div className="mt-0.5 text-[0.8125rem] leading-relaxed">
          <pre className="font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{content.text}</pre>
          <p className="mt-0.5 text-muted-foreground">{content.facts}</p>
          <p className="font-semibold">{content.next}</p>
        </div>
      );
    case 'usage_limit_continued':
      return <p className={cn(NOTE, 'mt-0.5')}>{content.summary}</p>;
    case 'comment':
      return <CommentText text={content.text} className="mt-0.5" />;
    case 'coordinator_started':
    case 'coordinator_ended':
    case 'state_changed':
    case 'issue_created':
    case 'operation':
    case 'queue':
      return null;
    case 'unknown':
      return (
        <p className="mt-0.5 flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <Plate tone="unknown">未知事件</Plate>
          这个版本的页面还不认识它
        </p>
      );
  }
}

/** One line for each question: the question, then the answer, or that it waits. */
function QuestionRows({ rows, count }: { rows: ActivityQuestionRow[]; count: number }) {
  if (rows.length === 0) return <p className={cn(NOTE, 'mt-0.5')}>{count} 个问题，题目读不出来</p>;
  return (
    <ol className="mt-0.5 space-y-0.5 text-[0.8125rem] leading-relaxed">
      {rows.map((row) => (
        <li key={row.question.id ?? row.question.question} className="wrap-anywhere">
          {row.question.question}
          <span className="text-muted-foreground"> → </span>
          <span className={row.answer ? 'font-semibold' : 'text-muted-foreground'}>{row.answerText}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The agent's last words of a turn, or the user's message: the beginning the activity keeps, its
 * first four lines (the agent's as plain lines, the marks of its markdown taken off; the user's
 * exactly as written), and the whole text, read from the session when opened (the agent's set as
 * markdown). The beginning is never passed off as the whole.
 */
function TextContent({ content, open }: { content: Extract<ActivityContent, { type: 'text' }>; open: boolean }) {
  const failed = content.delivery === 'failed';
  // The user's message carries its delivery; the agent's words do not.
  const prose = content.deliveryLabel === undefined;
  return (
    <div className="mt-0.5">
      {content.deliveryLabel !== undefined && content.delivery !== 'delivered' && (
        <p
          className={cn(
            'mb-0.5 flex items-center gap-1.5 text-xs',
            failed ? 'font-bold text-danger-ink' : 'text-muted-foreground',
          )}
        >
          <Lamp
            tone={failed ? 'fault' : content.delivery === 'pending' ? 'work' : 'off'}
            size="sm"
            breathe={content.delivery === 'pending'}
          />
          {content.deliveryLabel}
        </p>
      )}
      {open && content.fullTextTarget ? (
        <FullText target={content.fullTextTarget} excerpt={content.excerpt} prose={prose} />
      ) : (
        <p data-preview className="line-clamp-4 text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap">
          {prose ? plainPreview(content.excerpt) : content.excerpt}
          {content.truncated && '…'}
        </p>
      )}
      {content.truncated && !content.fullTextTarget && (
        <p className={cn(NOTE, 'mt-0.5')}>只记下了开头，共 {content.length} 字；会话里没有它的位置。</p>
      )}
    </div>
  );
}

/** The whole text, read once from the session's entry (its text never changes); while it is read, and if it cannot be, the beginning stays, said to be one. */
function FullText({ target, excerpt, prose }: { target: ActivityItemTarget; excerpt: string; prose: boolean }) {
  const read = useQuery({
    queryKey: queryKeys.itemText(target.sessionId, target.itemId),
    queryFn: () => api.getItem(target.sessionId, target.itemId),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const item = read.data;
  const text =
    item &&
    (item.kind === 'assistant_text' || item.kind === 'user_message') &&
    'text' in item &&
    typeof item.text === 'string'
      ? item.text
      : undefined;
  if (text !== undefined) {
    return prose ? (
      <div className="md">
        <LazyMarkdown text={text} />
      </div>
    ) : (
      <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap">{text}</p>
    );
  }
  return (
    <div>
      <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap">
        {prose ? plainPreview(excerpt) : excerpt}…
      </p>
      {read.isPending && (
        <p role="status" className={cn(NOTE, 'mt-1')}>
          正在读取全文…上面只是开头
        </p>
      )}
      {read.error && (
        <div className="mt-2">
          <ApiFault error={read.error} title="读不到全文，上面只是开头">
            <Button variant="secondary" size="sm" onClick={() => void read.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        </div>
      )}
      {item && text === undefined && (
        <p className={cn(NOTE, 'mt-1')}>会话里这一条不是文字，读不出全文；上面只是开头。</p>
      )}
    </div>
  );
}

/** What opening an event shows, by what it is; undefined when there is nothing more to see. */
function expansion(content: ActivityContent): string | undefined {
  switch (content.type) {
    case 'created':
      return '展开创建时的内容';
    case 'edited':
      return content.changes.some((change) => change.expandable) ? '展开前后对比' : undefined;
    case 'question':
      if (content.reply) return '展开全文和选项';
      // Still waiting, nothing is answered here: it opens to the options (KI-163).
      return content.rows.length > 0 || content.comment !== undefined
        ? activityQuestionActions(content.state, false).opens
        : undefined;
    case 'plan_version':
      return content.comment !== undefined && content.comment.length > (content.commentExcerpt?.length ?? 0)
        ? '展开整体意见'
        : undefined;
    case 'text':
      return content.truncated && content.fullTextTarget ? `展开全文（${content.length} 字）` : undefined;
    case 'error':
      return content.text !== content.firstLine ? '展开原始错误' : undefined;
    case 'restarts':
      return content.cycles.length > 1 ? '展开每一次' : undefined;
    case 'unknown':
      return '展开原始内容';
    default:
      return undefined;
  }
}

/** The rest of an event, opened on request. */
function Detail({ content }: { content: ActivityContent }) {
  switch (content.type) {
    case 'created': {
      // Created with the command line: an agent's words, not on the tint of the user's own.
      const Words = content.by ? AgentWords : OwnWords;
      return (
        <dl className="space-y-2">
          <div>
            <dt className="text-xs font-bold text-muted-foreground">描述</dt>
            <dd>
              <Words>{content.description}</Words>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-muted-foreground">额外验收要求</dt>
            <dd>
              {content.extraRequirements === null ? (
                <p className={NOTE}>没有填写</p>
              ) : (
                <Words>{content.extraRequirements}</Words>
              )}
            </dd>
          </div>
        </dl>
      );
    }
    case 'edited':
      return (
        <div className="space-y-3">
          {content.changes
            .filter((change) => change.expandable)
            .map((change, index) => (
              <div key={index}>
                <p className="text-xs font-bold">{change.label}</p>
                <div className="mt-1 grid gap-2 @lg:grid-cols-2">
                  <Side label="修改前" text={change.change.before as string | null} />
                  <Side label="修改后" text={change.change.after as string | null} />
                </div>
              </div>
            ))}
        </div>
      );
    case 'question':
      return <QuestionDetail content={content} />;
    case 'plan_version':
      return (
        <div>
          <p className="text-xs font-bold text-muted-foreground">整体意见</p>
          <OwnWords>{content.comment!}</OwnWords>
        </div>
      );
    case 'error':
      return (
        <pre className="max-h-60 overflow-auto rounded-sm bg-card p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-danger-ink">
          {content.text}
        </pre>
      );
    case 'restarts':
      return <RestartCycles cycles={content.cycles} />;
    case 'unknown':
      return (
        <pre className="max-h-60 overflow-auto rounded-sm bg-secondary p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
          {JSON.stringify({ data: content.data, subject: content.subject }, null, 2)}
        </pre>
      );
    default:
      return null;
  }
}

/** Each restart folded into one event, newest first as the activity is: when it went down, when it came back. */
function RestartCycles({ cycles }: { cycles: RestartCycle[] }) {
  return (
    <ol className="space-y-0.5 text-[0.8125rem] leading-5 text-muted-foreground">
      {cycles.toReversed().map((cycle) => {
        const sameDay = new Date(cycle.interruptedAt).toDateString() === new Date(cycle.resumedAt).toDateString();
        return (
          <li key={cycle.interruptedAt} data-restart>
            <When at={cycle.interruptedAt} /> 中断，
            {sameDay ? (
              <time dateTime={cycle.resumedAt} title={formatFull(cycle.resumedAt)} className="font-mono text-xs tabular">
                {formatClock(cycle.resumedAt)}
              </time>
            ) : (
              <When at={cycle.resumedAt} />
            )}{' '}
            恢复{cycle.continued && '，代发了 Continue.'}
          </li>
        );
      })}
    </ol>
  );
}

function Side({ label, text }: { label: string; text: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      {text === null ? (
        <p className={cn(NOTE, 'mt-1')}>没有填写</p>
      ) : (
        <OwnWords className="text-[0.8125rem]">{text}</OwnWords>
      )}
    </div>
  );
}

/** Every question with all its options, the chosen ones marked, the user's own words, and the overall thought. */
function QuestionDetail({ content }: { content: Extract<ActivityContent, { type: 'question' }> }) {
  return (
    <ol className="divide-y divide-rule border-y border-rule">
      {content.rows.map((row, index) => (
        <li key={row.question.id ?? index} className="py-2">
          <p className="text-[0.8125rem] font-bold wrap-anywhere">
            <span className="mr-1.5 text-muted-foreground tabular">{index + 1}.</span>
            {row.question.header && <span className="mr-1.5 text-muted-foreground">{row.question.header}</span>}
            {row.question.question}
          </p>
          {row.question.multiSelect && <p className={NOTE}>可以多选</p>}
          <ul className="mt-1.5 space-y-1.5">
            {row.question.options.map((option) => {
              const chosen = row.answer?.labels.includes(option.label) ?? false;
              return (
                <li key={option.label} className="flex items-start gap-2">
                  <Mark several={row.question.multiSelect} chosen={chosen} />
                  <span className="min-w-0">
                    <span className={cn('block text-[0.8125rem] leading-snug wrap-anywhere', chosen && 'font-bold')}>
                      {option.label}
                      {chosen && <span className="sr-only">（选了）</span>}
                    </span>
                    {option.description && <span className={cn(NOTE, 'block')}>{option.description}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {row.answer?.custom !== undefined && (
            <div className="mt-1.5">
              <div className="text-xs font-bold text-muted-foreground">自己输入</div>
              <OwnWords className="text-[0.8125rem]">{row.answer.custom}</OwnWords>
            </div>
          )}
          {!row.answer && <p className={cn(NOTE, 'mt-1')}>{row.answerText}</p>}
        </li>
      ))}
      {content.comment !== undefined && (
        <li className="py-2">
          <p className="text-[0.8125rem] font-bold">整体想法</p>
          <OwnWords className="text-[0.8125rem]">{content.comment}</OwnWords>
        </li>
      )}
    </ol>
  );
}

/** Where an event leads: open it, find it in its session, review its plan. Always shown, never behind a hover. */
function EventActions({
  entry,
  issue,
  sessions,
  expand,
}: {
  entry: ActivityDisplay;
  issue: Issue;
  sessions: Session[];
  expand: ReactNode;
}) {
  const { links, locate } = useWorkbenchFrame();
  const target = entry.sessionTarget;
  const index = target ? sessions.findIndex((session) => session.id === target.sessionId) : -1;
  const plan = entry.planTarget;
  const opensSession = SESSION_LINKS.has(entry.kind) || target?.itemId === null;
  const source = sessionSource(entry, issue, sessions);
  const created = entry.content.type === 'issue_created' ? entry.content : undefined;
  // A question still waiting is answered in its session (KI-163): the way there says so.
  const look =
    entry.content.type === 'question' && index >= 0
      ? activityQuestionActions(entry.content.state, sessions[index]!.readOnly !== null).locate
      : '在会话里看';
  if (!expand && !target && !plan && !source && !created) return null;
  return (
    <div className="-mx-1.5 mt-1 flex flex-wrap items-center gap-x-1">
      {expand}
      {plan && plan.issueId === issue.id && (
        <Link
          to={links.plan(plan.issueId, plan.itemId, plan.version)}
          className={cn(ACTION, 'font-semibold text-foreground')}
        >
          审阅 {versionLabel(plan.version)}
          <ChevronRight aria-hidden className="size-3.5" />
        </Link>
      )}
      {created && (
        <Link
          to={links.issue(created.issueId)}
          aria-label={`打开 #${created.issueNumber}「${created.title}」`}
          className={cn(ACTION, 'font-semibold text-foreground')}
        >
          打开 #{created.issueNumber}
          <ChevronRight aria-hidden className="size-3.5" />
        </Link>
      )}
      {source?.type === 'here' && (
        <button
          type="button"
          onClick={() => locate({ sessionId: source.sessionId, itemId: null })}
          aria-label={`打开${sessionName(sessions, source.index)}`}
          className={cn(ACTION, 'font-semibold text-foreground')}
        >
          <MessagesSquare aria-hidden className="size-3.5" />
          打开会话 {source.index + 1}
        </button>
      )}
      {source?.type === 'elsewhere' && (
        <Link
          to={links.issue(source.issueId, source.sessionId)}
          aria-label={`打开 #${source.number} 的会话「${source.name}」`}
          className={cn(ACTION, 'font-semibold text-foreground')}
        >
          打开 #{source.number} 的会话
          <ChevronRight aria-hidden className="size-3.5" />
        </Link>
      )}
      {target &&
        (index < 0 ? (
          <span className={cn(NOTE, 'px-1.5')}>它的会话不在这个 Issue 的会话里</span>
        ) : (
          <button
            type="button"
            onClick={() => locate(target)}
            aria-label={
              opensSession
                ? `打开${sessionName(sessions, index)}`
                : look === '在会话里看'
                  ? `在${sessionName(sessions, index)}里看这次${entry.title}`
                  : `在${sessionName(sessions, index)}里回答这次${entry.title}`
            }
            className={cn(ACTION, 'font-semibold text-foreground')}
          >
            {opensSession ? (
              <MessagesSquare aria-hidden className="size-3.5" />
            ) : (
              <LocateFixed aria-hidden className="size-3.5" />
            )}
            {opensSession ? `打开会话 ${index + 1}` : look}
          </button>
        ))}
    </div>
  );
}

/**
 * The session an agent's comment or issue came from (a client's has none to open): its session in
 * this issue, if it is still there; another issue's session, which that page opens (it is not looked
 * up here); none when the session was deleted. A session that created another issue is this issue's.
 */
function sessionSource(entry: ActivityDisplay, issue: Issue, sessions: Session[]) {
  const content = entry.content;
  const author =
    content.type === 'comment'
      ? content.author
      : content.type === 'created'
        ? content.by
        : content.type === 'issue_created'
          ? {
              type: 'agent' as const,
              issueId: issue.id,
              issueNumber: issue.number,
              sessionId: content.sessionId,
              sessionName: content.sessionName,
            }
          : undefined;
  if (author?.type !== 'agent') return undefined;
  const { issueId, issueNumber, sessionId, sessionName: name } = author;
  if (issueId !== issue.id) return { type: 'elsewhere' as const, issueId, number: issueNumber, sessionId, name };
  const index = sessions.findIndex((session) => session.id === sessionId);
  return index < 0 ? undefined : { type: 'here' as const, sessionId, index };
}

/** Events whose link is to their session as a whole (it began there), rather than to one entry of it. */
const SESSION_LINKS = new Set(['session_started', 'plan_executed']);

/** While the activity is read: a few cards' shapes. */
function CardsSkeleton() {
  return (
    <div className="space-y-2" aria-label="读取中">
      {[70, 45, 85].map((width, index) => (
        <div key={index} className={cn(CARD, 'flex gap-2.5 px-3 py-3')}>
          <span className="size-5 shrink-0 rounded-[2px] bg-muted" />
          <span className="h-4 animate-pulse rounded-sm bg-muted" style={{ width: `${width}%` }} />
        </div>
      ))}
    </div>
  );
}
