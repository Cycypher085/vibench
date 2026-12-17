import { useMutation } from '@tanstack/react-query';
import { cn } from 'cn';
import { Hourglass } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useDevices, useIssues, useProject } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { NoticeLine, noticeOf } from '@/components/desk-notice.tsx';
import { IssueNumber } from '@/components/issue-number.tsx';
import { indicationOf, issueLamp } from '@/components/issue-state.tsx';
import { Lamp, RowsSkeleton, VersionMark } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { PathTail } from '@/features/timeline/PlanCard.tsx';
import { useNow } from '@/features/workbench/use-now.ts';
import { useIssueHref } from '@/features/workbench/workbench-context.ts';
import type { Device, Issue } from '@/lib/api/types.ts';
import { formatSpan } from '@/lib/format.ts';
import {
  issuePlace,
  noHolderLine,
  projectQueue,
  QUEUE_RULE,
  type QueuePlace,
  queueWhat,
  releaseBlock,
  releaseConfirm,
  releaseNext,
  samePlace,
} from '@/lib/main-branch.ts';

// The project's main-branch queue (Issue #88, kb/docs/web/workbench.md「主分支」): one card, opened
// in place from a queue or hold badge or from the project page's strip. Read from the project's
// issue list, which issue.updated keeps live: the card follows releases and admissions as it stays open.

/** The ink rim of the heaviest marks (the hold badge, its row's slot, the row of the issue it opened from). */
export const INK_RIM = 'ring-1 ring-inset ring-foreground/60';

/**
 * The queue card in a popover over `children`, its trigger (a button). `from`: the issue whose badge
 * opened it. `open`, `onOpenChange`: held by a badge, which stays while its card is open (`useKept`).
 * Closing gives the focus back to the trigger (Radix).
 */
export function QueuePopover({
  projectId,
  from,
  children,
  ...held
}: {
  projectId: string;
  from?: Issue;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [own, setOwn] = useState(false);
  const open = held.open ?? own;
  const setOpen = held.onOpenChange ?? setOwn;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        aria-label="主分支排队"
        align="start"
        collisionPadding={16}
        className="w-[min(23rem,calc(100vw-2rem))] gap-0 overflow-hidden p-0 text-[0.8125rem]"
      >
        <QueueCard projectId={projectId} from={from} onLeave={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Who holds each place of the project's main branch and who waits for it, every row a link to its
 * issue (`onLeave` as it goes). From a holder's badge, its foot releases the place, asking in place first.
 *
 * `inline`: in Issue 信息, under the badge's face, only the other side of `from`'s place and no
 * card around it: the issues waiting for it and 释放主分支 while it holds the place, who holds it
 * while it waits; the title, the place and the frame left out. Its rows keep the card's sides
 * (12px): the caller sets them back to its own text.
 */
export function QueueCard({
  projectId,
  from,
  onLeave,
  inline = false,
}: {
  projectId: string;
  from?: Issue;
  onLeave: () => void;
  inline?: boolean;
}) {
  const issues = useIssues(projectId);
  const project = useProject(projectId);
  const devices = useDevices().data;
  // The card's own copy of `from` is the list's when newer: it moves from 排队 to 占用 as it stays open.
  const listed = from && issues.data?.find((issue) => issue.id === from.id);
  const current = listed && (!from || listed.revision >= from.revision) ? listed : from;
  const first = current && issuePlace(current);
  const places = useMemo(
    () => (issues.data && project.data ? projectQueue(issues.data, project.data, first) : undefined),
    [issues.data, project.data, first?.deviceId, first?.cwd],
  );
  const header = (where?: ReactNode) => inline ? null : (
    <header className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-0.5 border-b border-rule px-3 pt-2.5 pb-2">
      <h2 className="text-sm font-bold">主分支排队</h2>
      {where}
    </header>
  );
  if (issues.error || project.error) {
    return (
      <>
        {header()}
        <p className="px-3 py-3 text-muted-foreground">读不到这个项目的排队情况</p>
      </>
    );
  }
  if (!places || !project.data) {
    return (
      <>
        {header()}
        <div aria-label="主分支排队读取中" className="px-3 py-3">
          <RowsSkeleton rows={1} />
        </div>
      </>
    );
  }
  // Nobody holds or waits any more (it let go, and nobody waited): the project directory, empty.
  const shown = places.length
    ? places
    : [{ deviceId: project.data.deviceId, cwd: project.data.path, holders: [], queued: [] }];
  const deviceOf = (deviceId: string) => devices?.find((device) => device.id === deviceId);
  const nameOf = (deviceId: string) => deviceOf(deviceId)?.name ?? deviceId;
  if (inline) {
    if (!current || !first) return null;
    const mine = shown.find((place) => samePlace(place, first)) ?? { ...first, holders: [], queued: [] };
    return (
      <div className="text-[0.8125rem]">
        {current.run.mainHold ? (
          <>
            <QueuedRows place={mine} me={current.id} onLeave={onLeave} />
            <div className="grid gap-2 px-3 pt-1.5 text-[0.78125rem] text-muted-foreground">
              <ReleaseFoot issue={current} place={mine} />
            </div>
          </>
        ) : (
          <HolderRows place={mine} device={deviceOf(mine.deviceId)} me={current.id} onLeave={onLeave} />
        )}
      </div>
    );
  }
  const multi = shown.length > 1;
  const held = current?.run.mainHold ? shown.find((place) => samePlace(place, current.run.mainHold!)) : undefined;
  return (
    <>
      {header(
        multi ? (
          <span className="font-mono text-[0.6875rem] text-muted-foreground">{shown.length} 个目录</span>
        ) : (
          <Where name={nameOf(shown[0]!.deviceId)} cwd={shown[0]!.cwd} />
        ),
      )}
      <div className="max-h-[min(28rem,60vh)] overflow-y-auto pb-1.5">
        {shown.map((place, index) => (
          <section
            key={`${place.deviceId} ${place.cwd}`}
            aria-label={multi ? `${nameOf(place.deviceId)} ${place.cwd}` : undefined}
          >
            {multi && (
              <h3
                className={cn(
                  'flex min-w-0 items-baseline gap-2 px-3 pt-2.5 text-[0.78125rem] font-bold',
                  index > 0 && 'mt-1.5 border-t border-rule',
                )}
              >
                <span className="shrink-0">{nameOf(place.deviceId)}</span>
                <Where cwd={place.cwd} />
              </h3>
            )}
            <PlaceRows place={place} device={deviceOf(place.deviceId)} me={current?.id} onLeave={onLeave} />
          </section>
        ))}
      </div>
      <footer className="grid gap-2 border-t border-rule bg-desk px-3 py-2.5 text-[0.78125rem] text-muted-foreground">
        {current?.run.mainHold ? <ReleaseFoot issue={current} place={held} /> : <p>{QUEUE_RULE}。</p>}
      </footer>
    </>
  );
}

/** Mac mini · /Users/me/Code/shop-api, the path cut from the left. */
function Where({ name, cwd }: { name?: string; cwd: string }) {
  return (
    <span className="flex min-w-0 font-mono text-[0.6875rem] font-normal text-muted-foreground">
      {name && <span className="shrink-0">{name}&nbsp;·&nbsp;</span>}
      <PathTail path={cwd} />
    </span>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <div className="flex gap-1.5 px-3 pt-2 pb-0.5 text-xs font-bold text-muted-foreground">{children}</div>;
}

/** The · between the parts of a line, which stand apart by the line's gap. */
function Dot() {
  return <span aria-hidden>·</span>;
}

/** 等了 20 分钟, the span in figures that keep their width. */
function Span({ label, ms }: { label: string; ms: number }) {
  return (
    <span>
      {label} <span className="font-mono text-xs tabular">{formatSpan(ms)}</span>
    </span>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="pt-0.5 pr-3 pb-1.5 pl-[2.625rem] text-[0.78125rem] text-muted-foreground">{children}</p>;
}

function PlaceRows({
  place,
  device,
  me,
  onLeave,
}: {
  place: QueuePlace;
  device?: Device;
  me?: string;
  onLeave: () => void;
}) {
  return (
    <>
      <HolderRows place={place} device={device} me={me} onLeave={onLeave} />
      <QueuedRows place={place} me={me} onLeave={onLeave} />
    </>
  );
}

type RowsProps = { place: QueuePlace; me?: string; onLeave: () => void };

function HolderRows({ place, device, me, onLeave }: RowsProps & { device?: Device }) {
  const now = useNow();
  return (
    <>
      <Label>占用</Label>
      {place.holders.length === 0 && <Empty>{noHolderLine(place, device)}</Empty>}
      {place.holders.map((issue) => (
        <HolderRow key={issue.id} issue={issue} me={issue.id === me} now={now} onLeave={onLeave} />
      ))}
    </>
  );
}

function QueuedRows({ place, me, onLeave }: RowsProps) {
  const now = useNow();
  return (
    <>
      <Label>
        排队
        {place.queued.length > 0 && (
          <>
            <Dot />
            {place.queued.length}
          </>
        )}
      </Label>
      {place.queued.length === 0 && <Empty>没有 Issue 在排队</Empty>}
      {place.queued.map((issue) => (
        <Row
          key={issue.id}
          issue={issue}
          me={issue.id === me}
          onLeave={onLeave}
          slot={<VersionMark className="h-4 min-w-4 text-[0.6875rem]">{issue.run.queue!.position}</VersionMark>}
        >
          <span>{queueWhat(issue.run.queue!)}</span>
          <Dot />
          <Span label="等了" ms={now - Date.parse(issue.run.queue!.since)} />
        </Row>
      ))}
    </>
  );
}

function HolderRow({ issue, me, now, onLeave }: { issue: Issue; me: boolean; now: number; onLeave: () => void }) {
  const indication = indicationOf(issue);
  const lamp = issueLamp(issue, indication, useCategoryOf());
  return (
    <Row
      issue={issue}
      me={me}
      onLeave={onLeave}
      slot={
        <span className={cn('inline-grid size-5 place-items-center rounded-sm', INK_RIM)}>
          <Hourglass aria-hidden className="size-3" />
        </span>
      }
    >
      <Lamp tone={lamp} size="sm" breathe={indication.working} />
      <span>{indication.text}</span>
      <Dot />
      <Span label="占用" ms={now - Date.parse(issue.run.mainHold!.since)} />
    </Row>
  );
}

/** One issue of the card: its slot (the hourglass, or its place in the queue), number and title, then what it does; a link to it. */
function Row({
  issue,
  me,
  slot,
  onLeave,
  children,
}: {
  issue: Issue;
  me: boolean;
  slot: ReactNode;
  onLeave: () => void;
  children: ReactNode;
}) {
  const issueHref = useIssueHref();
  return (
    <Link
      to={issueHref(issue.id)}
      onClick={onLeave}
      aria-current={me ? 'true' : undefined}
      className={cn(
        'mx-1.5 grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 rounded-[3px] p-1.5 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
        me && INK_RIM,
      )}
    >
      <span className="inline-grid size-5 place-items-center">{slot}</span>
      <span className="truncate text-[0.84375rem] font-bold">
        <IssueNumber number={issue.number} /> {issue.title}
      </span>
      {me ? (
        <span className="rounded-sm border border-input px-1 pt-[3px] pb-0.5 text-[0.6875rem] leading-none font-bold whitespace-nowrap text-muted-foreground">
          这个 Issue
        </span>
      ) : (
        <span />
      )}
      <span className="col-span-2 col-start-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.78125rem] text-muted-foreground">
        {children}
      </span>
    </Link>
  );
}

/**
 * 释放主分支 at the card's foot, opened from a holder's badge: who starts once it lets go, or why it
 * cannot now. Pressed, it asks in place; a refusal is said in the card.
 */
function ReleaseFoot({ issue, place }: { issue: Issue; place: QueuePlace | undefined }) {
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const release = useMutation({
    mutationFn: () => api.releaseMainBranch(issue.id),
    onSuccess: (released) => {
      sync.storeIssue(released);
      setAsking(false);
    },
  });
  // The focus goes with what replaces the button, and back to it on 先不.
  useEffect(() => {
    if (asking) confirm.current?.focus();
    else if (asked.current) button.current?.focus();
    asked.current = asking;
  }, [asking]);
  const block = releaseBlock(issue);
  if (asking) {
    return (
      <div ref={confirm} tabIndex={-1} className="outline-none">
        <NoticeLine
          notice={{
            tone: 'caution',
            title: '释放主分支',
            note: `${releaseConfirm(issue)}这个 Issue 的状态不变。`,
            actions: [
              {
                label: release.isPending ? '释放中…' : '释放',
                run: () => release.mutate(),
                disabled: release.isPending,
              },
            ],
          }}
          onDismiss={() => {
            release.reset();
            setAsking(false);
          }}
        />
        {release.error && <NoticeLine notice={noticeOf('没有释放', release.error)} onDismiss={() => release.reset()} />}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Button
        ref={button}
        type="button"
        variant="secondary"
        size="sm"
        disabled={block !== undefined}
        onClick={() => setAsking(true)}
      >
        释放主分支
      </Button>
      <span>{block ?? releaseNext(place)}</span>
    </div>
  );
}
