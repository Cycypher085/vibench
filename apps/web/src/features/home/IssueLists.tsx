import { IssueNumber } from '@/components/issue-number.tsx';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { indicationOf, issueLamp } from '@/components/issue-state.tsx';
import { Lamp } from '@/components/panel.tsx';
import { WorkflowPlate } from '@/components/workflow-state.tsx';
import type { Issue, WorkbenchCard } from '@/lib/api/types.ts';
import { attentionLabel } from '@/lib/attention.ts';
import { activeSession, lastStir, recentWhen } from '@/lib/home.ts';
import { cardWorkflowState } from '@/lib/workflow-state.ts';
import { Dot, EmptyBox, HEADING_LINK, HOME_BLOCK, HomeBlock } from './parts.tsx';

/** Where a row of an issue goes: its page, a draft's too (编辑 and 启动 are there). */
function issueLink(issue: Issue): string {
  return v1.issue(issue.id);
}

/**
 * 工作中 across the projects, as the Workbench's tab has them (queued ones included; a shelved one
 * only while its agent is back at work by itself): the main session's lamp, the title and the
 * project, the latest tool call (mono) or the agent's last words, or for a shelved one what it was
 * shelved on; the main session and how long it has run (as the issue's header says it), at the right
 * from 640px, under the activity on a phone so that the title has the whole width.
 */
export function WorkingList({
  cards,
  projectNames,
  now,
}: {
  cards: WorkbenchCard[];
  projectNames: Map<string, string>;
  now: number;
}) {
  return (
    <HomeBlock id={HOME_BLOCK.working} title="工作中" count={cards.length}>
      {cards.length === 0 ? (
        <EmptyBox>没有工作中的 Issue</EmptyBox>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-panel-edge bg-card">
          {cards.map((card) => (
            <WorkingRow key={card.issue.id} card={card} projectName={projectNames.get(card.issue.projectId)} now={now} />
          ))}
        </ul>
      )}
    </HomeBlock>
  );
}

function WorkingRow({ card, projectName, now }: { card: WorkbenchCard; projectName: string | undefined; now: number }) {
  const { issue, glance } = card;
  const indication = indicationOf(issue);
  const lamp = issueLamp(issue, indication, useCategoryOf());
  const active = activeSession(issue, now);
  // One element for the session in either place: a third line in the text's column on a phone.
  return (
    <li data-issue-id={issue.id} className="border-b border-rule last:border-b-0">
      <Link
        to={issueLink(issue)}
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-3 transition-colors hover:bg-secondary active:bg-accent max-sm:grid-cols-[auto_minmax(0,1fr)]"
      >
        <Lamp tone={lamp} breathe={indication.working} label={indication.text} className="mt-1" />
        <div className="min-w-0">
          <p className="flex min-w-0 items-baseline gap-2">
            <span className="truncate font-bold"><IssueNumber number={issue.number} /> {issue.title}</span>
            {projectName && <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{projectName}</span>}
          </p>
          {issue.run.shelf ? (
            <p className="mt-0.5 truncate text-[0.8125rem] text-muted-foreground">
              已搁置
              <Dot />
              {attentionLabel(issue.run.shelf.reason)}
            </p>
          ) : glance.activity ? (
            <p
              className={
                glance.activity.kind === 'tool_call'
                  ? 'mt-0.5 truncate font-mono text-xs text-muted-foreground'
                  : 'mt-0.5 truncate text-[0.8125rem] text-muted-foreground'
              }
            >
              {glance.activity.text}
            </p>
          ) : (
            <p className="mt-0.5 truncate text-[0.8125rem] text-muted-foreground">{indication.text}</p>
          )}
        </div>
        {active && (
          <div
            data-active-session
            className="flex flex-col items-end gap-0.5 text-xs text-muted-foreground max-sm:col-start-2 max-sm:mt-1 max-sm:flex-row max-sm:items-baseline max-sm:gap-0"
          >
            <span className="font-mono">
              #{active.number} {active.name}
            </span>
            <span className="sm:hidden">
              <Dot />
            </span>
            <span>
              已进行 <span className="font-mono tabular">{active.ran}</span>
            </span>
          </div>
        )}
      </Link>
    </li>
  );
}

/**
 * 最近动过的 Issue: at most eight, none of the blocks above, the latest stir first. From 1024px four
 * columns (the issue, the project, its plate, the time) and the way to the Workbench; on a phone
 * the title and the plate, then the project and the time. Nothing at all: no block.
 */
export function RecentIssues({
  cards,
  projectNames,
  now,
}: {
  cards: WorkbenchCard[];
  projectNames: Map<string, string>;
  now: number;
}) {
  if (cards.length === 0) return null;
  const today = new Date(now);
  return (
    <HomeBlock
      id={HOME_BLOCK.recent}
      title="最近动过的 Issue"
      action={
        <Link to={v1.workbench()} className={`${HEADING_LINK} max-lg:hidden`}>
          在 Workbench 看全部
        </Link>
      }
    >
      <div className="overflow-hidden rounded-lg border border-panel-edge bg-card">
        <div
          aria-hidden
          className="grid grid-cols-[minmax(0,1fr)_10.5rem_8.5rem_6rem] gap-x-3 border-b border-rule px-3.5 py-2 text-xs font-bold text-muted-foreground max-sm:hidden"
        >
          <span>Issue</span>
          <span>项目</span>
          <span>状态</span>
          <span className="text-right">时间</span>
        </div>
        <ul>
          {cards.map((card) => {
            const { issue } = card;
            const when = new Date(lastStir(card)).toISOString();
            return (
              <li key={issue.id} data-issue-id={issue.id} className="border-b border-rule last:border-b-0">
                <Link
                  to={issueLink(issue)}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3.5 py-2.5 transition-colors hover:bg-secondary active:bg-accent sm:grid-cols-[minmax(0,1fr)_10.5rem_8.5rem_6rem]"
                >
                  <span className="truncate font-semibold"><IssueNumber number={issue.number} /> {issue.title}</span>
                  <span className="truncate text-[0.8125rem] text-muted-foreground max-sm:order-3">
                    {projectNames.get(issue.projectId) ?? ''}
                  </span>
                  <span className="max-sm:order-2 max-sm:justify-self-end">
                    {/* The workflow state, as the project list shows it, from the card: the home page reads no categories. */}
                    <WorkflowPlate state={cardWorkflowState(issue, card.glance.category)} />
                  </span>
                  <time
                    dateTime={when}
                    className="text-right font-mono text-xs text-muted-foreground tabular max-sm:order-4"
                  >
                    {recentWhen(when, today)}
                  </time>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </HomeBlock>
  );
}
