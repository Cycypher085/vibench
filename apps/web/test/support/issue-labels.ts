/** pnpm issue:labels --wire <wire.json> --out <directory> */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { indicationOf, issueLamp } from '../../src/components/issue-state.tsx';
import type { Category, Issue, ProjectSummary, WorkbenchList } from '../../src/lib/api/types.ts';
import { attentionCategory, attentionLabel } from '../../src/lib/attention.ts';
import { projectGlances } from '../../src/lib/home.ts';
import { ALL, listIssues } from '../../src/lib/issue-list.ts';
import { issueStatusLabel } from '../../src/lib/labels.ts';
import { holdLine, queueFailure, queuePlace, queueWhat } from '../../src/lib/main-branch.ts';
import { groupCards, tabOf } from '../../src/lib/workbench.ts';
import { cardWorkflowState, displayStatus, workflowStateOf } from '../../src/lib/workflow-state.ts';

// The subset of the Server's wire.json used by the old pages.
interface Wire {
  now: string;
  projects: ProjectSummary[];
  categories: Category[];
  issues: { issue: Issue }[];
  workbench: WorkbenchList;
}

function labels(issue: Issue, categories: Category[], now: number) {
  const indication = indicationOf(issue);
  const queue = issue.run.queue;
  return {
    id: issue.id,
    workflow: workflowStateOf(issue, categories),
    status: issueStatusLabel(displayStatus(issue)),
    lamp: issueLamp(issue, indication, attentionCategory),
    working: indication.working,
    text: indication.text,
    attention: issue.run.attention && attentionLabel(issue.run.attention.reason),
    shelf: issue.run.shelf && `已搁置 · ${attentionLabel(issue.run.shelf.reason)}`,
    tab: tabOf(issue, now) ?? null,
    queue: queue && {
      task: queueWhat(queue),
      place: queue.failure ? null : queuePlace(queue),
      failure: queue.failure && queueFailure(queue.failure, queue.kind),
    },
    hold: holdLine(issue, now) ?? null,
  };
}

export function issueLabels(wire: Wire) {
  const now = Date.parse(wire.now);
  if (!Number.isFinite(now)) throw new Error('wire.json 缺少有效的固定时间');
  const { cards, projects } = wire.workbench;
  const issues = wire.issues.map(({ issue }) => issue);
  const categoriesOf = (id: string) => wire.categories.filter((c) => c.projectId === id);
  return {
    projects: projectGlances(wire.projects, cards, new Date(now)).map(({ project }) => {
      const own = issues.filter((issue) => issue.projectId === project.id);
      const order = (sort: 'updated' | 'number') =>
        listIssues(own, categoriesOf(project.id), { selection: ALL, query: '', sort }).map((issue) => issue.id);
      return { id: project.id, byNumber: order('number'), byUpdated: order('updated') };
    }),
    issues: issues.map((issue) => labels(issue, categoriesOf(issue.projectId), now)),
    tabs: (['attention', 'working', 'hold', 'ended'] as const).map((tab) => ({
      tab,
      groups: groupCards(cards, tab, projects, now).map((group) => ({
        projectId: group.project.id,
        cards: group.cards.map(({ issue, glance }) => ({
          id: issue.id,
          workflow: cardWorkflowState(issue, glance.category),
        })),
      })),
    })),
  };
}

if (import.meta.main) {
  const {
    values: { wire, out },
  } = parseArgs({ options: { wire: { type: 'string' }, out: { type: 'string' } } });
  if (!wire || !out) throw new Error('用法 pnpm issue:labels --wire <wire.json> --out <目录>');
  const result = issueLabels(JSON.parse(readFileSync(wire, 'utf8')));
  mkdirSync(out, { recursive: true, mode: 0o700 });
  writeFileSync(join(out, 'labels.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
}
