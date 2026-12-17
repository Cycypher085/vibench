import { listActivities } from '../domain/issue-views/activities.ts';
/** pnpm issue:display-export --db <existing database> --out <directory> --now <ISO instant> */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { drizzle } from 'drizzle-orm/node-sqlite';
import type { Issue } from '@vibench/http';
import { openDatabaseReadOnly, type Db } from '../db/client.ts';
import { issues } from '../db/schema.ts';
import { listCategories } from '../domain/kanban/categories.ts';
import { listIssueItems } from '../domain/issue-sessions/issue-items.ts';
import { ProjectService } from '../domain/projects.ts';
import { issueView } from '../domain/issue-views/issue.ts';
import { listWorkbench } from '../domain/issue-views/workbench.ts';

function readWire(db: Db, now: Date) {
  // listSummaries only reads the database. Do not start a runtime, connect devices or run migrations.
  const projects = new ProjectService(db, undefined!, undefined!, () => now).listSummaries();
  const ids = db.select({ id: issues.id }).from(issues).orderBy(issues.id).all();
  return {
    now: now.toISOString(),
    projects,
    categories: projects.flatMap((project) => listCategories(db, project.id)),
    issues: ids.map(({ id }) => ({
      issue: issueView(db, id),
      activities: listActivities(db, id),
      items: listIssueItems(db, id),
    })),
    workbench: listWorkbench(db, now),
  };
}

// The baseline compares both end times and the version of the entire view.
function displayFields(issue: Issue) {
  return {
    id: issue.id,
    projectId: issue.projectId,
    number: issue.number,
    status: issue.run.status,
    toMergeAt: issue.run.toMergeAt,
    categoryId: issue.board.categoryId,
    attention: issue.run.attention,
    shelf: issue.run.shelf,
    errorText: issue.run.errorText,
    endedAt: issue.endedAt,
    runEndedAt: issue.run.endedAt,
    revision: issue.revision,
    queue: issue.run.queue,
    mainHold: issue.run.mainHold,
    mainReleasedAt: issue.run.mainReleasedAt,
    dependsOn: issue.dependsOn,
    attachmentIds: issue.attachments.map((a) => a.id),
  };
}

function displayOf(wire: ReturnType<typeof readWire>) {
  const categories = new Map(wire.categories.map((c) => [c.id, c]));
  return {
    projects: wire.projects,
    issues: wire.issues.map(({ issue, activities }) => {
      const fields = displayFields(issue);
      const { name, type } = categories.get(fields.categoryId)!;
      return {
        ...fields,
        category: { name, type },
        activities: activities.map(({ id, kind, attention, updatedAt }) => ({ id, kind, attention, updatedAt })),
      };
    }),
    cards: wire.workbench.cards.map(({ issue, glance }) => ({ issue: displayFields(issue), glance })),
  };
}

export function exportIssueDisplay(path: string, out: string, now: Date) {
  using client = openDatabaseReadOnly(path);
  const db = drizzle({ client });
  const wire = db.transaction(() => readWire(db, now));
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const write = (name: string, data: unknown) =>
    writeFileSync(join(out, name), JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  write('wire.json', wire);
  write('display.json', displayOf(wire));
  return wire;
}

if (import.meta.main) {
  const {
    values: { db, out, now },
  } = parseArgs({
    options: { db: { type: 'string' }, out: { type: 'string' }, now: { type: 'string' } },
  });
  if (!db || !out || !now || !/(?:Z|[+-]\d\d:\d\d)$/.test(now) || !Number.isFinite(Date.parse(now))) {
    throw new Error('用法 pnpm issue:display-export --db <库> --out <目录> --now <带时区的 ISO 时间>');
  }
  exportIssueDisplay(db, out, new Date(now));
}
