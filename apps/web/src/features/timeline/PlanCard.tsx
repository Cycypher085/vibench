import { ExecutePlanDialog } from '@/features/session/ExecutePlanDialog.tsx';
import { cn } from 'cn';
import { ChevronRight, FileText } from 'lucide-react';
import { type ReactNode, useContext, useState } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useEntryVersion } from '@/app/queries.ts';
import { ApiFault, Lamp, Plate, type PlateTone, VersionMark } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { IssueItemVersion, RequestItem } from '@/lib/api/types.ts';
import { type Plan, type PlanCardState, planCard, planSource, versionLabel } from '@/lib/plan-review.ts';
import { IssueContext, Row } from './parts.tsx';
import { RequestEntry } from './RequestEntry.tsx';


const PLATE_TONE: Record<PlanCardState, PlateTone> = {
  pending: 'ink',
  revised: 'ink',
  executed: 'ink',
  cancelled: 'faint',
  closed: 'unknown',
  unread: 'unknown',
};

/**
 * claude's plan on the register (ExitPlanMode): not the plan itself, which is read and annotated
 * on its own page, but a card saying there is one, which version of the issue's plan it is, where
 * it is and how long. How it stands, and what was written on it, is on its version among the
 * issue's items; the entry only points there. While claude waits it opens the review, or executes
 * the plan: the planning session ends and a new one starts with full permissions. Executing asks
 * twice. A plan of a shape the web does not know is shown as the request came. A plan the Reporter
 * handed in (spec B) is the same card, with a small line under the file saying where it came from.
 *
 * In the Workbench's session pane (an older session's plan, answered there) the review opens in
 * the Workbench (`review`), and the pane goes to the new main session once executed (`onExecuted`).
 */
export function PlanCard({
  item,
  time,
  review: reviewOf,
  onExecuted,
}: {
  item: RequestItem;
  time?: string;
  /** Where the version's review opens; the phone's review page unless given. */
  review?: (version: IssueItemVersion) => string;
  /** Told once the plan was executed. */
  onExecuted?: () => void;
}) {
  const issueId = useContext(IssueContext);
  const { version, items } = useEntryVersion(issueId, item.issueItemVersionId);
  const card = planCard(item, version);
  if (!card) return <RequestEntry item={item} time={time} />;
  const { plan } = card;
  const pending = card.state === 'pending';
  // Without its version the card has nowhere to open.
  const review =
    issueId && version
      ? (reviewOf?.(version) ?? v1.planReview(issueId, version.issueItemId, version.version))
      : undefined;
  const waiting = pending || (card.state === 'unread' && item.state === 'pending');

  return (
    // Waiting on the user while it waits for a review: it is their move.
    <Row node={<Lamp tone={waiting ? 'ask' : 'off'} />} time={time} tint={waiting ? 'waiting' : undefined}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {card.version !== undefined && <VersionMark>{versionLabel(card.version)}</VersionMark>}
        <span className="text-sm font-bold">{card.title}</span>
        <Plate tone={PLATE_TONE[card.state]}>{card.plate}</Plate>
      </div>
      <PlanFile to={review} label={`打开 plan：${plan.title ?? '没有标题'}`}>
        <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block text-[0.9375rem] leading-snug font-bold wrap-anywhere',
              !plan.title && 'text-muted-foreground',
            )}
          >
            {plan.title ?? '没有标题的 plan'}
          </span>
          <span className="mt-0.5 flex min-w-0 gap-2 font-mono text-xs text-muted-foreground">
            {/* The Reporter's file is named in full on the line below. */}
            {plan.filePath && !plan.via && <PathTail path={plan.filePath} />}
            <span className="shrink-0 tabular">{plan.lines} 行</span>
          </span>
        </span>
        {review && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
      </PlanFile>
      <PlanSource plan={plan} className="mt-1.5" />
      {issueId && version && review ? (
        pending ? (
          <Waiting issueId={issueId} version={version} note={card.note} review={review} onExecuted={onExecuted} />
        ) : (
          <div className="mt-2 flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[0.8125rem] leading-relaxed text-muted-foreground">{card.note}</p>
            <Button asChild variant="ghost" size="sm" className="-mr-1.5 text-muted-foreground">
              <Link to={review}>查看</Link>
            </Button>
          </div>
        )
      ) : (
        <Unread error={items.error} retry={() => void items.refetch()} />
      )}
    </Row>
  );
}

/** The plan as a file: the whole box opens its review page, once the card knows where that is. */
function PlanFile({ to, label, children }: { to: string | undefined; label: string; children: ReactNode }) {
  const box = 'flex items-center gap-2.5 rounded-md border border-input bg-card px-3 py-2.5';
  if (to === undefined) return <div className={box}>{children}</div>;
  return (
    <Link
      to={to}
      aria-label={label}
      className={cn(
        box,
        'group transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {children}
    </Link>
  );
}

/** The card's version is not among the issue's items the web holds: being read, or it could not be read. */
function Unread({ error, retry }: { error: unknown; retry: () => void }) {
  if (error) {
    return (
      <div className="mt-2">
        <ApiFault error={error} title="读不到这一版 plan 的状态">
          <p className="w-full text-[0.8125rem] leading-relaxed">读到之前不能打开审阅，也不能执行。</p>
          <Button type="button" variant="secondary" size="sm" onClick={retry}>
            再试一次
          </Button>
        </ApiFault>
      </div>
    );
  }
  return <p className="mt-2 text-[0.8125rem] leading-relaxed text-muted-foreground">正在读取这一版的状态…</p>;
}

/**
 * Where the plan came from (`planSource`), when it says: 由 Reporter 从 <path> 交上, the path in
 * full as a machine printed it, wrapping wherever it must. Nothing for a plan the agent gave in plan mode.
 */
export function PlanSource({ plan, className }: { plan: Pick<Plan, 'filePath' | 'via'>; className?: string }) {
  const source = planSource(plan);
  if (!source) return null;
  const [before, after] = plan.filePath ? source.split(plan.filePath) : [source];
  return (
    <p data-plan-source className={cn('text-xs leading-relaxed wrap-anywhere text-muted-foreground', className)}>
      {before}
      {plan.filePath && <span className="font-mono">{plan.filePath}</span>}
      {after}
    </p>
  );
}

/** A path cut at its start when it does not fit, so that the file's name stays. */
export function PathTail({ path }: { path: string }) {
  return (
    <span className="min-w-0 truncate text-left [direction:rtl]" title={path}>
      <bdi dir="ltr">{path}</bdi>
    </span>
  );
}

/** While claude waits: open the review, or execute the plan as it stands. */
function Waiting({
  issueId,
  version,
  note,
  review,
  onExecuted,
}: {
  issueId: string;
  version: IssueItemVersion;
  note: string | undefined;
  review: string;
  onExecuted: (() => void) | undefined;
}) {
  const [confirming, setConfirming] = useState(false);
  return <>
    {note && <p className="mt-2 text-[0.8125rem] leading-relaxed font-semibold">{note}</p>}
    <div className="mt-2 flex gap-2">
      <Button asChild variant="secondary" className="flex-1"><Link to={review}>打开审阅</Link></Button>
      <Button type="button" className="flex-[1.4]" onClick={() => setConfirming(true)}>执行 Plan</Button>
    </div>
    {confirming && (
      <ExecutePlanDialog issueId={issueId} version={version} onClose={() => setConfirming(false)} onExecuted={onExecuted} />
    )}
  </>;
}
