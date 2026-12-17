import { IssueNumber } from '@/components/issue-number.tsx';
import { cn } from 'cn';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useDeviceName } from '@/app/queries.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { CategoryTag } from '@/components/attention-filter.tsx';
import { IssueStatusPlate, indicationOf, issueLamp } from '@/components/issue-state.tsx';
import { Lamp, Plate } from '@/components/panel.tsx';
import { WorktreeBadge } from '@/features/worktree/WorktreeBadge.tsx';
import type { Issue, IssueGlance, WorkbenchCard } from '@/lib/api/types.ts';
import { type AttentionCategory, attentionLabel, attentionLamp, cardDetail } from '@/lib/attention.ts';
import { formatSpan, formatWhen } from '@/lib/format.ts';
import { initialSessionLabel } from '@/lib/initial-session.ts';
import { issueSessions } from '@/lib/session-state.ts';
import { usageLimitDisplay } from '@/lib/usage-limit.ts';
import { sessionNameOf, sessionNamesOf, tabOf, type WorkbenchTab } from '@/lib/workbench.ts';
import { displayStatus } from '@/lib/workflow-state.ts';


/**
 * One issue in the sidebar: the same row in every tab, saying what matters there. Waiting for you:
 * why, for how long, what exactly (never the opening of the agent's last words), and the main
 * session's name. Working, and a shelved issue on hold: how it stands, the name, how long it has
 * run and what it does now. A draft: its category, when it was made, plan mode and dependencies.
 * Ended: how and when, and the names of the sessions it went through. A card that left the tab
 * while selected stays in its place, faded, with what it became on a plate.
 *
 * The whole card opens the issue, but the link is only its title, stretched over the card (a button
 * cannot sit inside a link): a waiting card's tag stands above it and only looks at its category.
 */
export function IssueCard({
  card,
  tab,
  selected,
  lingering,
  now,
  onPick,
  category = null,
  onCategory,
}: {
  card: WorkbenchCard;
  tab: WorkbenchTab;
  selected: boolean;
  lingering?: string;
  now: number;
  /** Pressed: the sidebar floating over the page closes. */
  onPick?: () => void;
  /** The category 轮到你 looks at, and how to look at another (null: all of them). */
  category?: AttentionCategory | null;
  onCategory?: (category: AttentionCategory | null) => void;
}) {
  const { issue, glance } = card;
  // A card left behind says how it stands now: its body and lamp follow the tab it went to.
  const shown = lingering ? (tabOf(issue, now) ?? tab) : tab;
  // On hold, a shelved issue looks as one of 工作中 does (how it stands, 已搁置 · 原因); a draft as a draft.
  const look = shown === 'hold' && displayStatus(issue) !== 'draft' ? 'working' : shown;
  return (
    <li
      className={cn(
        'relative flex items-start gap-2.5 px-3 py-2.5 transition-colors duration-150 hover:bg-secondary has-[a:active]:bg-accent',
        // Chosen like an option of the question card: the rim turns ink and doubles, nothing moves.
        selected && 'bg-accent inset-ring-2 inset-ring-foreground hover:bg-accent',
      )}
    >
      <div className={cn('flex min-w-0 flex-1 items-start gap-2.5', lingering && 'opacity-50')}>
        <CardLamp issue={issue} tab={look} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[0.9375rem] leading-snug font-bold wrap-anywhere">
            <Link
              to={v1.workbench(issue.id, tab)}
              onClick={onPick}
              aria-current={selected ? 'page' : undefined}
              data-lingering={lingering ? '' : undefined}
              className="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              <IssueNumber number={issue.number} /> {issue.title}
            </Link>
          </p>
          <CardBody issue={issue} glance={glance} tab={look} now={now} category={category} onCategory={onCategory} />
        </div>
      </div>
      {lingering && (
        <Plate tone="faint" className="pointer-events-none absolute top-2.5 right-3">
          {lingering}
        </Plate>
      )}
    </li>
  );
}

/**
 * Waiting for you: lit in the category of what it waits for, as its tag (a card left in the tab
 * without a reason: 等你). Working, or shelved: how it stands. A draft white, an ended one unlit.
 */
function CardLamp({ issue, tab }: { issue: Issue; tab: WorkbenchTab }) {
  const categoryOf = useCategoryOf();
  if (tab === 'attention') {
    const reason = issue.run.attention?.reason;
    const label = reason === 'error' ? '出错，等你处理' : reason === 'usage_limit' ? '等待额度' : '等你处理';
    return <Lamp tone={reason === undefined ? 'ask' : attentionLamp(reason, categoryOf)} label={label} className="mt-1" />;
  }
  if (tab === 'working') {
    const indication = indicationOf(issue);
    const lamp = issueLamp(issue, indication, categoryOf);
    return <Lamp tone={lamp} breathe={indication.working} label={indication.text} className="mt-1" />;
  }
  return <Lamp tone={tab === 'hold' ? 'idle' : 'off'} label={tab === 'hold' ? '草稿' : '已结束'} className="mt-1" />;
}

function CardBody({
  issue,
  glance,
  tab,
  now,
  category,
  onCategory,
}: {
  issue: Issue;
  glance: IssueGlance;
  tab: WorkbenchTab;
  now: number;
  category: AttentionCategory | null;
  onCategory?: (category: AttentionCategory | null) => void;
}) {
  switch (tab) {
    case 'attention':
      return <Waiting issue={issue} glance={glance} now={now} category={category} onCategory={onCategory} />;
    case 'working':
      return <Running issue={issue} glance={glance} now={now} />;
    case 'hold':
      return <NotStarted issue={issue} glance={glance} now={now} />;
    case 'ended':
      return <Ended issue={issue} now={now} />;
  }
}

/** A line of facts under the title: 13px, faded, the parts apart. */
function Facts({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        'mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.8125rem] leading-snug text-muted-foreground',
        className,
      )}
    >
      {children}
    </p>
  );
}

/** A session's name, as it was given: never translated. */
function SessionName({ name, className }: { name: string | undefined; className?: string }) {
  if (name === undefined) return null;
  return <span className={cn('font-mono text-xs wrap-anywhere', className)}>{name}</span>;
}

/** A duration or a time, as the machine measured it. */
function Measure({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs tabular">{children}</span>;
}

/** Why it waits, on its category's tag (pressed: that category alone, or all of them again), then how long, the worktree, the session. */
function Waiting({
  issue,
  glance,
  now,
  category,
  onCategory,
}: {
  issue: Issue;
  glance: IssueGlance;
  now: number;
  category: AttentionCategory | null;
  onCategory?: (category: AttentionCategory | null) => void;
}) {
  const own = useCategoryOf()(issue.run.attention?.reason ?? '');
  // The session's device: a resume refused on it names it.
  const device = useDeviceName(issue.run.session?.deviceId);
  const { attention } = issue.run;
  if (!attention) return null;
  const detail = cardDetail(issue.run, glance, now, device);
  const looked = own !== undefined && own === category;
  return (
    <>
      <Facts>
        <CategoryTag
          size="sm"
          category={own}
          text={attentionLabel(attention.reason)}
          pressed={looked}
          onPress={onCategory && (() => onCategory(looked ? null : (own ?? null)))}
          className="relative z-[1]"
        />
        <span>
          等了 <Measure>{formatSpan(now - Date.parse(attention.since))}</Measure>
        </span>
        <WorktreeBadge issue={issue} />
        <SessionName name={sessionNameOf(issue)} className="ml-auto" />
      </Facts>
      {detail && <p className="mt-1 line-clamp-2 text-[0.8125rem] leading-snug wrap-anywhere">{detail}</p>}
    </>
  );
}

function Running({ issue, glance, now }: { issue: Issue; glance: IssueGlance; now: number }) {
  const first = issueSessions(issue)[0];
  const indication = indicationOf(issue);
  const { activity } = glance;
  return (
    <>
      <Facts>
        <span className="text-foreground">{indication.text}</span>
        {issue.run.shelf && <Plate tone="faint">已搁置 · {attentionLabel(issue.run.shelf.reason)}</Plate>}
        <SessionName name={sessionNameOf(issue)} />
        {first && (
          <span>
            已运行 <Measure>{formatSpan(now - Date.parse(first.createdAt))}</Measure>
          </span>
        )}
        <WorktreeBadge issue={issue} />
      </Facts>
      {issue.run.status === 'usage_limited' ? (
        <p className="mt-1 truncate text-[0.8125rem] text-muted-foreground">{usageLimitDisplay(issue, now).next.text}</p>
      ) : activity && (
        <p
          className={cn(
            'mt-1 truncate text-muted-foreground',
            activity.kind === 'tool_call' ? 'font-mono text-xs' : 'text-[0.8125rem]',
          )}
        >
          {activity.text}
        </p>
      )}
    </>
  );
}

function NotStarted({ issue, glance, now }: { issue: Issue; glance: IssueGlance; now: number }) {
  return (
    <>
      <Facts>
        <span className="text-foreground">{glance.category.name}</span>
        <span>创建于 {formatWhen(issue.createdAt, new Date(now))}</span>
        <span data-initial-session>{initialSessionLabel(issue.run)}</span>
        <WorktreeBadge issue={issue} />
      </Facts>
      {glance.dependencies.length > 0 && (
        <p className="mt-1 truncate text-[0.8125rem] text-muted-foreground">
          依赖 {glance.dependencies.map((dependency) => `#${dependency.number} ${dependency.title}`).join('、')}
        </p>
      )}
    </>
  );
}

function Ended({ issue, now }: { issue: Issue; now: number }) {
  const names = sessionNamesOf(issue);
  return (
    <Facts>
      <IssueStatusPlate status={displayStatus(issue)} />
      {issue.endedAt && <span>结束于 {formatWhen(issue.endedAt, new Date(now))}</span>}
      {names.length > 0 && <SessionName name={names.join(' > ')} />}
      <WorktreeBadge issue={issue} />
    </Facts>
  );
}
