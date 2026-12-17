import { IssueNumber } from '@/components/issue-number.tsx';
import { Check, Play } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useIssueItems } from '@/app/queries.ts';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { CategoryFilter, CategoryTag, categoryLabel } from '@/components/attention-filter.tsx';
import { Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { useMediaQuery, WIDE_SCREEN } from '@/components/use-media-query.ts';
import { useWidth } from '@/components/use-width.ts';
import { ExecutePlanDialog } from '@/features/session/ExecutePlanDialog.tsx';
import { StateChangeConfirm } from '@/features/workbench/StateChangeConfirm.tsx';
import { IssueSection } from '@/features/workbench/IssueSection.tsx';
import { useLifecycle } from '@/features/workbench/use-lifecycle.ts';
import { MergeButton, useMergeBlock } from '@/features/worktree/MergeButton.tsx';
import { acceptLabel } from '@/lib/workflow-state.ts';
import { MergeDialog } from '@/features/worktree/MergeDialog.tsx';
import type { WorkbenchCard } from '@/lib/api/types.ts';
import {
  type AttentionCategory,
  attentionHeading,
  type CategoryCounts,
  cardsInCategory,
} from '@/lib/attention.ts';
import { homeAction, waitedLong } from '@/lib/home.ts';
import { waitingVersion } from '@/lib/plan-versions.ts';
import { issueSessions } from '@/lib/session-state.ts';
import { BLOCK_TARGET, Dot, EmptyBox, HOME_BLOCK, HomeBlock, ReadFault } from './parts.tsx';

/** The category looked at, and how to look at another (null: all of them), as HomePage holds it. */
interface Looking {
  category: AttentionCategory | null;
  onCategory: (category: AttentionCategory | null) => void;
}

/**
 * 轮到你 across the projects, on plain Register Paper rather than the Workbench's category frame, so
 * that what each row waits for is what stands out: one row an issue, the latest first, with why (on a
 * tag in its category's colour), how long once it is over 8 hours, the project and the main session, and
 * what can be done from here: a plan reviewed or executed, a verification confirmed, a merge started, or
 * the way to the issue for everything else. Nothing waiting: a dashed line instead of the sheet.
 *
 * One category can be looked at alone, from the strip (beside the label where the block has room for
 * both, atop the sheet where it has not) or a row's tag: the label then says how many of all are
 * shown, and a line at the foot how many are put away, with the way back to all of them.
 */
export function WaitingBlock({
  cards,
  counts,
  category,
  onCategory,
  projectNames,
  now,
}: Looking & {
  cards: WorkbenchCard[];
  counts: CategoryCounts;
  projectNames: Map<string, string>;
  now: number;
}) {
  const categoryOf = useCategoryOf();
  const wide = useMediaQuery(WIDE_SCREEN);
  const [block, setBlock] = useState<HTMLDivElement | null>(null);
  const width = useWidth(block);
  // The block's own width, not the screen's: beside the issues' column it is narrower than on a tablet.
  const beside = width === undefined ? wide : width >= BESIDE_LABEL;
  if (cards.length === 0)
    return (
      <HomeBlock id={HOME_BLOCK.waiting} title="轮到你">
        <EmptyBox>没有在等你的 Issue</EmptyBox>
      </HomeBlock>
    );
  const shown = cardsInCategory(cards, category, categoryOf);
  const filter = <CategoryFilter counts={counts} value={category} onChange={onCategory} />;
  return (
    <div ref={setBlock} id={HOME_BLOCK.waiting} className={BLOCK_TARGET}>
      <IssueSection
        title="轮到你"
        mark={<Lamp tone="ask" />}
        note={category ? `${shown.length} / ${cards.length} 个 Issue` : `${cards.length} 个 Issue`}
        aside={beside && filter}
        bodyClassName="py-0"
      >
        {!beside && <div className="-mx-4 border-b border-rule px-3.5 pt-3 pb-2.5">{filter}</div>}
        <ul>
          {shown.map((card) => (
            <li
              key={card.issue.id}
              data-issue-id={card.issue.id}
              className="border-t border-rule py-3.5 first:border-t-0"
            >
              <WaitingRow
                card={card}
                projectName={projectNames.get(card.issue.projectId)}
                now={now}
                category={category}
                onCategory={onCategory}
              />
            </li>
          ))}
        </ul>
        {category && (
          <p className="flex flex-wrap items-center gap-x-2 border-t border-rule pt-1.5 pb-2 text-[0.8125rem]">
            <span className="text-muted-foreground">
              只看「{categoryLabel(category)}」，其余 {cards.length - shown.length} 个先收起
            </span>
            <button
              type="button"
              onClick={() => onCategory(null)}
              className="rounded-sm py-2 font-bold underline underline-offset-2 outline-none hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:ml-auto"
            >
              看全部
            </button>
          </p>
        )}
      </IssueSection>
    </div>
  );
}

/**
 * Narrower than this, 轮到你 has no room for its label and the strip side by side: the label with
 * its longest note is about 200px, the strip about 470px, more once the counts have two digits.
 */
const BESIDE_LABEL = 720;

function WaitingRow({
  card,
  projectName,
  now,
  category,
  onCategory,
}: Looking & { card: WorkbenchCard; projectName: string | undefined; now: number }) {
  const text = <WaitingText card={card} projectName={projectName} now={now} category={category} onCategory={onCategory} />;
  switch (homeAction(card)) {
    case 'plan':
      return <PlanRow card={card} text={text} />;
    case 'acceptance':
      return <AcceptanceRow card={card} text={text} />;
    case 'merge':
      return <MergeRow card={card} text={text} />;
    case 'other':
      return (
        <RowFrame
          text={text}
          buttons={
            <Button asChild variant="secondary" size="sm">
              <Link to={v1.issue(card.issue.id)}>去处理</Link>
            </Button>
          }
        />
      );
  }
}

/**
 * The title, to the issue; under it why it waits, on its category's tag (pressed: that category
 * alone, or all of them again), then how long (only over 8 hours), the project and the main session;
 * on a phone the tag has a line of its own.
 */
function WaitingText({
  card,
  projectName,
  now,
  category,
  onCategory,
}: Looking & {
  card: WorkbenchCard;
  projectName: string | undefined;
  now: number;
}) {
  const { issue } = card;
  const attention = issue.run.attention!;
  const own = useCategoryOf()(attention.reason);
  const looked = own !== undefined && own === category;
  // The main session, numbered as the session list numbers it.
  const number = issueSessions(issue).findIndex((session) => session.id === issue.run.session?.id) + 1;
  const waited = waitedLong(attention.since, now);
  return (
    <>
      <Link
        to={v1.issue(issue.id)}
        className="text-[0.9375rem] leading-snug font-bold wrap-anywhere hover:underline"
      >
        <IssueNumber number={issue.number} /> {issue.title}
      </Link>
      <div className="mt-1.5 flex flex-wrap items-center gap-y-1.5 text-[0.8125rem] leading-snug text-muted-foreground">
        <CategoryTag
          category={own}
          text={attentionHeading(attention.reason)}
          pressed={looked}
          onPress={() => onCategory(looked ? null : (own ?? null))}
        />
        <span aria-hidden className="basis-full sm:hidden" />
        {waited && (
          <span>
            <LeadDot first />
            等了 <span className="font-mono text-xs tabular">{waited}</span>
          </span>
        )}
        {projectName && (
          <span>
            <LeadDot first={!waited} />
            {projectName}
          </span>
        )}
        {issue.run.session && (
          <span className="min-w-0 wrap-anywhere">
            <LeadDot first={!waited && !projectName} />
            <span className="font-mono text-xs">
              {number > 0 && `#${number} `}
              {issue.run.session.name}
            </span>
          </span>
        )}
      </div>
    </>
  );
}

/** The dot before a part of the line under the title; on a phone the first after the tag starts a line, without one. */
function LeadDot({ first }: { first: boolean }) {
  return first ? (
    <span className="max-sm:hidden">
      <Dot />
    </span>
  ) : (
    <Dot />
  );
}

/** The text with the buttons at its right, or under it on a phone; what the buttons bring up goes under the row. */
function RowFrame({ text, buttons, below }: { text: ReactNode; buttons: ReactNode; below?: ReactNode }) {
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">{text}</div>
        <div className="flex shrink-0 flex-wrap gap-2">{buttons}</div>
      </div>
      <div className="mt-3 space-y-2 empty:hidden">{below}</div>
    </>
  );
}

/**
 * plan 等你审阅: 审阅 V2 opens that version's review page; 执行 Plan opens the execute sheet of the
 * issue page. The issue's versions are read only once it is pressed; executed, the row leaves with
 * the push that clears the wait.
 */
function PlanRow({ card, text }: { card: WorkbenchCard; text: ReactNode }) {
  const { issue, glance } = card;
  const plan = glance.plan!;
  const [executing, setExecuting] = useState(false);
  const items = useIssueItems(executing ? issue.id : undefined);
  const waiting = executing ? waitingVersion(items.data, issue.run.session?.id) : undefined;
  const reading = executing && items.isPending;
  return (
    <>
      <RowFrame
        text={text}
        buttons={
          <>
            <Button asChild variant="secondary" size="sm">
              <Link to={v1.planReview(issue.id, plan.itemId, plan.version)}>审阅 V{plan.version}</Link>
            </Button>
            <Button size="sm" onClick={() => setExecuting(true)} disabled={reading}>
              <Play />
              {reading ? '读取中…' : '执行 Plan'}
            </Button>
          </>
        }
        below={
          executing &&
          (items.error ? (
            <ReadFault
              error={items.error}
              title="读不到 plan 的版本"
              onRetry={() => void items.refetch()}
              retrying={items.isFetching}
            />
          ) : (
            items.data &&
            !waiting && (
              <p className="text-[0.8125rem] text-muted-foreground">
                这一版 plan 已经不在等待了，进入 Issue 看它现在的样子。
              </p>
            )
          ))
        }
      />
      {waiting && (
        <ExecutePlanDialog issueId={issue.id} version={waiting.version} onClose={() => setExecuting(false)} />
      )}
    </>
  );
}

/**
 * 等你合并 (To Merge plan「Merge 按钮和合并弹层」): Merge opens the merge dialog here, as on the issue
 * page, without leaving the home page; started, the row leaves with the push that clears the wait.
 * Held back, the reason is under the row.
 */
function MergeRow({ card, text }: { card: WorkbenchCard; text: ReactNode }) {
  const { issue } = card;
  const [merging, setMerging] = useState(false);
  const blocked = useMergeBlock(issue);
  return (
    <>
      <RowFrame
        text={text}
        buttons={
          <>
            <Button asChild variant="secondary" size="sm">
              <Link to={v1.issue(issue.id)}>去处理</Link>
            </Button>
            <MergeButton issue={issue} blocked={blocked} onMerge={() => setMerging(true)} size="sm" />
          </>
        }
        below={blocked && <p className="text-[0.8125rem] text-muted-foreground">{blocked}</p>}
      />
      {merging && <MergeDialog issue={issue} onClose={() => setMerging(false)} />}
    </>
  );
}

/**
 * 验证通过了，等你确认: 看报告 goes to the issue; 确认通过 ends it as the issue header does, asking
 * first under the row when the agent works or the worktree holds work not merged. 先合并 there goes
 * to the issue, where the merge is done.
 */
function AcceptanceRow({ card, text }: { card: WorkbenchCard; text: ReactNode }) {
  const { issue } = card;
  const navigate = useNavigate();
  const lifecycle = useLifecycle(issue);
  const accepting = lifecycle.pending.end === 'done';
  return (
    <RowFrame
      text={text}
      buttons={
        <>
          <Button asChild variant="secondary" size="sm">
            <Link to={v1.issue(issue.id)}>看报告</Link>
          </Button>
          <Button size="sm" onClick={lifecycle.accept} disabled={accepting}>
            <Check />
            {accepting ? '确认中…' : acceptLabel(issue)}
          </Button>
        </>
      }
      below={
        <>
          <StateChangeConfirm issue={issue} lifecycle={lifecycle} onMerge={() => void navigate(v1.issue(issue.id))} />
          {lifecycle.notice && <NoticeLine notice={lifecycle.notice} onDismiss={lifecycle.dismissNotice} />}
        </>
      }
    />
  );
}
