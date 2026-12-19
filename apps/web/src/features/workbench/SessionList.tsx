import { NotGitNotice } from '@/features/issue/NotGitNotice.tsx';
import { useProject } from '@/app/queries.ts';
import { cn } from 'cn';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, useId, useRef, useState } from 'react';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { Lamp, Plate } from '@/components/panel.tsx';
import { ReviewTag } from '@/features/submissions/SessionReview.tsx';
import { VERDICT, VerdictTag } from '@/features/submissions/verdict.tsx';
import { pastNeedsUser, reviewOf, verdictOf } from '@/lib/submissions.ts';
import type { Issue, Session } from '@/lib/api/types.ts';
import { sessionInfo, sessionRowLamp } from '@/lib/session-card.ts';
import { issueSessions } from '@/lib/session-state.ts';
import { SessionCard } from './SessionCard.tsx';
import { useNow } from './use-now.ts';

const ENDED = new Set(['done', 'cancelled']);

/**
 * The columns every row shares (a subgrid of the list): the lamp, #, the name, the info, the state
 * and the chevron. The name and the info share the room the state leaves, each up to what it needs
 * (the name at least 92px where the list is wide enough, at most what the longest name a session can
 * have takes): short of room, a name wraps where it has a hyphen rather than being cut, and the
 * info gives way from its end (SessionRow), never under `--info-min` (infoMin): room for its context
 * usage, which is never cut. The state is never cut and takes what is left over, so it stands at the
 * right. The lamp's and the chevron's columns hold the rows' 8px sides, so that a row's hover runs
 * to the sheet's edges.
 */
const COLUMNS =
  'grid grid-cols-[26px_26px_fit-content(12.5rem)_minmax(var(--info-min),max-content)_auto_24px] gap-x-2 max-sm:grid-cols-[26px_26px_minmax(0,1fr)_auto_24px]';

/**
 * On a phone (the issue page below 640px) a row takes two lines: the name with the state at its
 * right, and under them the info across both columns, up to the chevron. The lamp, the number and
 * the chevron stand across both lines.
 */
const TWO_LINES = 'max-sm:row-span-2';

/**
 * The info's least width: 3.5rem holds the model's start, or a context usage of two figures
 * (` • ctx 63%`); a full one, ` • ctx 100%`, takes 4rem, given only then, as it takes it from the names.
 */
function infoMin(sessions: Session[]): string {
  return sessions.some((session) => (session.contextUsage?.percent ?? 0) >= 100) ? '4rem' : '3.5rem';
}

/**
 * The issue's sessions, one row each, oldest first (the issue column spec「会话」): the lamp of its
 * process, its number, its name as given, its model and how long it has gone on, how it stands with
 * its marks (the verdict of a verification session, a Code Review's 已交报告, 待 Code Review or 待验收,
 * 当前). One row is open at a time, its card
 * under it: the session the pane shows (`shown`) when the issue is opened, and again whenever that
 * changes from outside (located from the activity, a session added). Pressing another row shows it
 * in the pane too (`onSelect`) and opens it; pressing the open one folds it and leaves the pane
 * alone. The arrow keys, Home and End go along the rows. The last row adds a session (`onNew`) while
 * the issue is not over. With `pages` (the issue page on a phone) no row opens: pressing one goes to
 * its session's page (`onOpen`).
 */
export function SessionList({
  issue,
  shown,
  onSelect,
  onOpen,
  onNew,
  pages = false,
}: {
  issue: Issue;
  /** The id of the session the pane shows. */
  shown: string;
  onSelect: (sessionId: string) => void;
  /** Opens the session in the session pane, unfolding it or opening the drawer first. */
  onOpen: (sessionId: string) => void;
  onNew?: () => void;
  /** Each session has its own page, which a row goes to, its card not opened in place. */
  pages?: boolean;
}) {
  const notGit = useProject(issue.projectId).data?.git === false;
  const sessions = issueSessions(issue);
  const now = useNow();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState<string | undefined>(pages ? undefined : shown);
  // The open row follows the session shown whenever that changes from outside.
  const [following, setFollowing] = useState(shown);
  if (shown !== following) {
    setFollowing(shown);
    setOpen(pages ? undefined : shown);
  }

  const press = (sessionId: string) => {
    if (open === sessionId) return setOpen(undefined);
    setOpen(sessionId);
    if (!pages) onSelect(sessionId);
  };

  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    const rows = [...list.current!.querySelectorAll<HTMLButtonElement>('button[data-session-id]')];
    const at = rows.indexOf(event.currentTarget);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, to))]!.focus();
  };

  return (
    <ul ref={list} className={cn('@container', COLUMNS)} style={{ '--info-min': infoMin(sessions) } as CSSProperties}>
      <li
        aria-hidden
        className="col-span-full grid grid-cols-subgrid border-b border-rule pb-1.5 text-xs leading-none font-bold text-muted-foreground"
      >
        <span />
        <span>#</span>
        <span className="@min-[28rem]:min-w-[92px]">名称</span>
        <span className="max-sm:hidden">info</span>
        <span className="text-right">状态</span>
        <span />
      </li>
      {sessions.map((session, index) => (
        <SessionRow
          key={session.id}
          issue={issue}
          session={session}
          number={index + 1}
          now={now}
          open={open === session.id}
          onFold={() => press(session.id)}
          page={pages}
          onPress={() => (pages ? onOpen(session.id) : press(session.id))}
          onKeyDown={move}
          onOpen={() => onOpen(session.id)}
        />
      ))}
      {onNew && !ENDED.has(issue.run.status) && (
        <li className="col-span-full">
          {notGit ? <NotGitNotice projectId={issue.projectId} /> : <button
            type="button"
            onClick={onNew}
            className="grid min-h-11 w-full grid-cols-[26px_minmax(0,1fr)] items-center gap-x-2 pr-2 text-left text-sm font-semibold text-muted-foreground transition-colors duration-150 outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex pl-2">
              <Plus aria-hidden className="size-4" />
            </span>
            新建会话
          </button>}
        </li>
      )}
    </ul>
  );
}

/**
 * One session's row: only the session's own fields (its lamp, `sessionInfo`), never its timeline, so
 * that the list reads no session's history; the open card reads its session's (SessionCard).
 */
function SessionRow({
  issue,
  session,
  number,
  now,
  open,
  page,
  onFold,
  onPress,
  onKeyDown,
  onOpen,
}: {
  issue: Issue;
  session: Session;
  number: number;
  now: number;
  open: boolean;
  /** Pressing the row goes to the session's page: it has no card to open. */
  page: boolean;
  onFold: () => void;
  onPress: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onOpen: () => void;
}) {
  const card = useId();
  const described = useId();
  const main = session.id === issue.run.session?.id;
  const lamp = sessionRowLamp(issue, session, useCategoryOf());
  const waiting = session.waitingForUser != null;
  // A 待你确认 the issue no longer waits for is not shown: the row says its process instead.
  const past = pastNeedsUser(issue, session.verification);
  const verdict = past ? undefined : verdictOf(session);
  const review = reviewOf(session);
  const info = sessionInfo(session, now);
  // A verification session's verdict, a Code Review's report, says how it stands, as in the design; its
  // lamp still tells the process, and its name read aloud still says it.
  const verdictShown = session.verification !== null && !past;
  const said = (verdictShown || session.review) && !waiting && session.report?.status !== 'reporting' ? undefined : lamp.label;
  return (
    <li className="relative col-span-full grid grid-cols-subgrid border-b border-rule">
      <button
        type="button"
        aria-expanded={page ? undefined : open}
        aria-controls={open ? card : undefined}
        aria-describedby={described}
        data-session-id={session.id}
        data-lamp={lamp.tone}
        data-verdict={verdict}
        data-review={review}
        aria-label={[
          `#${number} ${session.name}`,
          lamp.label,
          waiting && lamp.label !== '等你回答' && '等你回答',
          verdict && VERDICT[verdict]!.label,
          review && (review === 'submitted' ? '已交 Code Review 报告' : '还没有交 Code Review 报告'),
          main && '当前会话',
        ]
          .filter(Boolean)
          .join('，')}
        onClick={onPress}
        onKeyDown={onKeyDown}
        className="col-span-full grid min-h-11 grid-cols-subgrid items-center text-left text-sm transition-colors duration-150 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className={cn('flex pl-2', TWO_LINES)}>
          <Lamp tone={lamp.tone} size="sm" breathe={lamp.breathe} />
        </span>
        <span className={cn('font-mono text-[0.8125rem] tabular opacity-75', TWO_LINES)}>#{number}</span>
        <span
          data-name
          className="py-1 font-mono text-[0.8125rem] leading-snug font-bold break-words max-sm:col-start-3 max-sm:row-start-1 max-sm:self-baseline max-sm:pt-2.5 max-sm:pb-0"
        >
          {session.name}
        </span>
        {/* The model with its context usage, which never gives way, then how long and from when: those
            give way first, cut, and go to a second line out of sight once they have not 3em; then
            the model, cut. On a phone from when is not said and how long is never cut: the model
            gives way, cut. */}
        <span
          id={described}
          data-info
          className="flex h-[1lh] min-w-0 flex-wrap overflow-hidden text-xs whitespace-nowrap text-muted-foreground max-sm:col-span-2 max-sm:col-start-3 max-sm:row-start-2 max-sm:mb-2.5 max-sm:flex-nowrap"
        >
          <span className="flex min-w-0">
            <span data-model className="min-w-0 truncate font-mono font-bold text-foreground">
              {info.model}
            </span>
            {info.contextPercent !== undefined && (
              <span data-context className="shrink-0">
                <Bullet />
                ctx <span className="font-mono tabular">{info.contextPercent}%</span>
              </span>
            )}
          </span>
          <span data-span className="min-w-[3em] flex-1 basis-0 truncate max-sm:flex-none">
            <Bullet />
            {info.span}
            <span data-started className="max-sm:hidden">
              （<span className="font-mono tabular">{info.startedAt}</span> 起）
            </span>
          </span>
        </span>
        <span
          data-state
          data-waiting={waiting ? '' : undefined}
          className={cn(
            'flex items-center justify-end gap-1.5 text-[0.8125rem] whitespace-nowrap text-muted-foreground',
            'max-sm:col-start-4 max-sm:row-start-1 max-sm:self-baseline',
          )}
        >
          {said}
          {waiting && said !== '等你回答' && <span>等你回答</span>}
          {session.review && <ReviewTag className="h-[22px]" />}
          {verdictShown && <VerdictTag verdict={session.verification!.verdict} className="h-[22px]" />}
          {main && <Plate className="h-5 px-1.5 text-[0.6875rem] tracking-[0.06em]">当前</Plate>}
        </span>
        <span className={cn('flex pr-2', 'max-sm:col-start-5 max-sm:row-span-2 max-sm:row-start-1')}>
          {page ? (
            <span aria-hidden className="w-8" />
          ) : (
            <ChevronDown
              aria-hidden
              className={cn('size-4 text-muted-foreground transition-transform duration-150', open && 'rotate-180')}
            />
          )}
        </span>
      </button>
      {page && (
        <button
          type="button"
          aria-label={`${open ? '收起' : '展开'} #${number} 会话卡片`}
          aria-expanded={open}
          aria-controls={open ? card : undefined}
          onClick={onFold}
          className="absolute top-0 right-0 grid h-11 w-10 place-items-center rounded-sm hover:bg-secondary"
        >
          <ChevronDown className={cn('size-4', open && 'rotate-180')} />
        </button>
      )}
      {open && <SessionCard id={card} issue={issue} session={session} number={number} onOpen={onOpen} />}
    </li>
  );
}

/** The dot between the parts of a row's info, its spaces kept at the start of a part. */
function Bullet() {
  return (
    <span aria-hidden className="whitespace-pre opacity-60">
      {' • '}
    </span>
  );
}
