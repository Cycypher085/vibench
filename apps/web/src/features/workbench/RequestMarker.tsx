import { cn } from 'cn';
import { ArrowLeft, ChevronDown, ChevronRight } from 'lucide-react';
import { createContext, type ReactNode, useContext, useId, useState } from 'react';
import { Link } from 'react-router';
import { useEntryVersion, useIssue } from '@/app/queries.ts';
import { Lamp, Plate, type PlateTone, VersionMark } from '@/components/panel.tsx';
import { IssueContext, Row, SessionReadOnly } from '@/features/timeline/parts.tsx';
import { PlanCard } from '@/features/timeline/PlanCard.tsx';
import { CancelQuestion } from '@/features/timeline/QuestionForm.tsx';
import { QuestionCard, UnsentDraft } from '@/features/timeline/QuestionCard.tsx';
import { Answer, NOTE, OwnWords } from '@/features/timeline/QuestionParts.tsx';
import { RequestEntry } from '@/features/timeline/RequestEntry.tsx';
import type { RequestItem } from '@/lib/api/types.ts';
import { queuedVersion } from '@/lib/main-branch.ts';
import { type PlanCardState, planCard, versionLabel } from '@/lib/plan-review.ts';
import { cardView } from '@/lib/question.ts';
import { type RequestPlace, requestPlace } from '@/lib/request-place.ts';
import { useWorkbenchFrame } from './workbench-context.ts';

/**
 * The session pane shows an older session, whose questions and plans are answered in the pane: they
 * do not come to the issue's pending action, which is the main session's alone.
 */
export const OlderSession = createContext(false);

/**
 * claude's question or plan in the session pane. The main session's is a mark pointing to the
 * pending action (RequestMarker). An older session's is the card to answer it with, as the phone's
 * register has it: the question card, or the plan card whose review opens in the Workbench, keeping
 * the session shown, and whose execution goes on to the new main session.
 */
export function PaneRequest({ item, time }: { item: RequestItem; time?: string }) {
  const older = useContext(OlderSession);
  const issueId = useContext(IssueContext);
  const { links, selectSession } = useWorkbenchFrame();
  if (!older) return <RequestMarker item={item} time={time} />;
  if (item.request.kind === 'question') return <QuestionCard item={item} time={time} />;
  if (item.request.kind === 'plan')
    return (
      <PlanCard
        item={item}
        time={time}
        review={issueId ? (version) => links.plan(issueId, version.issueItemId, version.version) : undefined}
        onExecuted={() => selectSession(undefined)}
      />
    );
  return <RequestEntry item={item} time={time} />;
}

/**
 * The main session's question or plan in the session pane: not the card to answer it with, which
 * is the issue column's pending action, but a compact read-only mark of it and how it went ("Agent 提了
 * 3 个问题 · 已回答", "Plan V2 · 已发回批注"), opening on request to what was asked and answered.
 * A question still waiting that the pending action does not hold (the issue was shelved, KI-163) is
 * answered here: the card to answer it with, as an older session's. Requests of other kinds, and
 * shapes the web does not know, show as they came.
 */
function RequestMarker({ item, time }: { item: RequestItem; time?: string }) {
  const issueId = useContext(IssueContext);
  const issue = useIssue(issueId ?? '').data;
  const { toPending } = useWorkbenchFrame();
  const kind = item.request.kind;
  const place =
    kind === 'question' || kind === 'plan'
      ? requestPlace(kind, issue ? issue.run.attention : undefined, toPending !== undefined)
      : undefined;
  if (kind === 'question' && item.state === 'pending' && place?.type === 'here')
    return <QuestionCard item={item} time={time} />;
  if (kind === 'question' && cardView(item).kind !== 'unknown')
    return <QuestionMarker item={item} time={time} place={place!} />;
  if (kind === 'plan' && item.issueItemVersionId != null) return <PlanMarker item={item} time={time} place={place!} />;
  return <RequestEntry item={item} time={time} />;
}

const REQUEST_STATE: Record<string, { label: string; tone: PlateTone }> = {
  pending: { label: '等你处理', tone: 'ink' },
  answered: { label: '已回答', tone: 'ink' },
};

/** 只能查看: a question still waiting in a session that can only be read, which nothing answers any more. */
const READ_ONLY_STATE = { label: '只能查看', tone: 'faint' } as const;

function QuestionMarker({ item, time, place }: { item: RequestItem; time?: string; place: RequestPlace }) {
  const view = cardView(item, useContext(SessionReadOnly));
  const count = view.kind === 'unknown' ? 0 : view.questions.length;
  const refused = view.kind === 'closed' ? view.readOnlyNote : undefined;
  const state = refused
    ? READ_ONLY_STATE
    : view.kind === 'closed' && view.plate
      ? { label: view.plate, tone: 'faint' as const }
      : REQUEST_STATE[item.state];
  const pending = item.state === 'pending' && !refused;
  return (
    <Marker
      time={time}
      pending={pending}
      place={place}
      title={`Agent 提了 ${count} 个问题`}
      plate={
        <>
          <Plate tone={state?.tone ?? 'unknown'}>{state?.label ?? item.state}</Plate>
          {view.kind === 'form' && <CancelQuestion item={item} />}
        </>
      }
      opens={`展开 Agent 提的 ${count} 个问题`}
    >
      <ol className="divide-y divide-rule border-y border-rule">
        {view.kind === 'answered'
          ? view.questions.map((answered, index) => (
              <li key={index} className="py-2">
                <p className="text-[0.8125rem] font-bold wrap-anywhere">
                  <span className="mr-1.5 text-muted-foreground tabular">{index + 1}.</span>
                  {answered.question.question}
                </p>
                <Answer answered={answered} />
              </li>
            ))
          : view.kind !== 'unknown' &&
            view.questions.map((question, index) => (
              <li key={index} className="py-2">
                <p className="text-[0.8125rem] font-bold wrap-anywhere">
                  <span className="mr-1.5 text-muted-foreground tabular">{index + 1}.</span>
                  {question.question}
                </p>
                <p className={NOTE}>{question.options.map((option) => option.label).join(' / ')}</p>
              </li>
            ))}
        {view.kind === 'answered' && view.comment !== undefined && (
          <li className="py-2">
            <p className="text-[0.8125rem] font-bold">整体想法</p>
            <OwnWords className="text-[0.8125rem]">{view.comment}</OwnWords>
          </li>
        )}
      </ol>
      {view.kind === 'closed' && <UnsentDraft item={item} questions={view.questions} readOnlyNote={refused} />}
      {view.kind === 'closed' && (view.note || refused || !view.plate) && (
        <p className={cn(NOTE, 'mt-2')}>{view.note ?? refused ?? '回答的内容读不出来。'}</p>
      )}
    </Marker>
  );
}

const PLAN_STATE: Record<PlanCardState, { label: string; tone: PlateTone }> = {
  pending: { label: '等你处理', tone: 'ink' },
  revised: { label: '已发回批注', tone: 'ink' },
  executed: { label: '已执行', tone: 'ink' },
  cancelled: { label: '已作废', tone: 'faint' },
  closed: { label: '已回答', tone: 'unknown' },
  unread: { label: '正在读取…', tone: 'unknown' },
};

const QUEUED_STATE = { label: '已排队执行', tone: 'ink' } as const;

function PlanMarker({ item, time, place }: { item: RequestItem; time?: string; place: RequestPlace }) {
  const issueId = useContext(IssueContext);
  const { links } = useWorkbenchFrame();
  const { version } = useEntryVersion(issueId, item.issueItemVersionId);
  const issue = useIssue(issueId ?? '').data;
  const card = planCard(item, version);
  if (!card) return <RequestEntry item={item} time={time} />;
  // Queued to be executed (kb/docs/web/workbench.md「主分支」): nothing waits on the user, the issue column says where it stands.
  const queued = card.state === 'pending' && card.version !== undefined && queuedVersion(issue) === card.version;
  const state = queued ? QUEUED_STATE : PLAN_STATE[card.state];
  const pending = !queued && (card.state === 'pending' || (card.state === 'unread' && item.state === 'pending'));
  const review = issueId && version ? links.plan(issueId, version.issueItemId, version.version) : undefined;
  return (
    <Marker
      time={time}
      pending={pending}
      place={place}
      review={review}
      title={
        <>
          {card.version !== undefined && <VersionMark className="mr-1.5">{versionLabel(card.version)}</VersionMark>}
          Plan
        </>
      }
      plate={<Plate tone={state.tone}>{state.label}</Plate>}
      opens="展开这一版 plan"
    >
      <p className="text-[0.8125rem] font-bold wrap-anywhere">{card.plan.title ?? '没有标题的 plan'}</p>
      {card.note && <p className={NOTE}>{card.note}</p>}
      {review && (
        <Link
          to={review}
          className="mt-1 inline-flex h-8 items-center text-[0.8125rem] font-semibold underline decoration-input underline-offset-4 hover:decoration-foreground"
        >
          打开这一版的审阅
        </Link>
      )}
    </Marker>
  );
}

/** The mark itself: a line on the register, opening to what it is about; while it waits, where it is handled. */
function Marker({
  time,
  pending,
  place,
  review,
  title,
  plate,
  opens,
  children,
}: {
  time?: string;
  pending: boolean;
  place: RequestPlace;
  /** The review of a plan's version, where `place` may lead. */
  review?: string;
  title: ReactNode;
  plate: ReactNode;
  opens: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { toPending } = useWorkbenchFrame();
  return (
    // Waiting on the user while it waits: it is their move.
    <Row node={<Lamp tone={pending ? 'ask' : 'off'} size="sm" />} time={time} tint={pending ? 'waiting' : undefined}>
      <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex items-center text-[0.8125rem] font-bold">{title}</span>
        {plate}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={id}
          aria-label={opens}
          className="-my-1 ml-auto flex h-8 items-center gap-1 rounded-sm px-1.5 text-[0.8125rem] text-muted-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? '收起' : '展开'}
          <ChevronDown aria-hidden className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      {pending && place.type === 'pending' &&
        (toPending ? (
          // On the session page the pending action is a page up: the line goes there.
          <button type="button" onClick={toPending} className={LEAD}>
            <span className="flex-1">{place.text}</span>
            <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" />
          </button>
        ) : (
          <p className="mt-1 flex items-center gap-1.5 text-[0.8125rem] font-semibold">
            <ArrowLeft aria-hidden className="size-3.5" />
            {place.text}
          </p>
        ))}
      {pending && place.type === 'review' && review && (
        // Shelved: nothing in 待你处理 holds the plan; its review does.
        <Link to={review} className={LEAD}>
          <span className="flex-1">{place.text}</span>
          <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" />
        </Link>
      )}
      <div id={id} hidden={!open} className="mt-2">
        {open && children}
      </div>
    </Row>
  );
}

const LEAD =
  'mt-1 flex w-full items-center gap-1.5 rounded-[3px] bg-accent px-2 py-2 text-left text-[0.8125rem] font-semibold outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring';
