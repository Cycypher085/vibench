import {
  crdCoordinators as c,
  crdEntries,
  crdWorkerSessions as registrations,
  crdWorkers,
  DEFAULTS,
  routerRowNeedsUser,
  workerIsWorking,
} from '@vibench/coordinator';
import type { DeckAttentionRow, DeckCoordinatorRef, DeckCoordinatorRow, DeckIssueRef } from '@vibench/http';
import { and, eq, gt, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { coordinatorIssues as links, issues, projects } from '../../db/schema.ts';
import { attentionByCoordinator, routerSummary } from '../coordinator-views.ts';
import { runnableSessionFacts } from '../issue-sessions/replica-work.ts';

function sources(tx: Tx, where?: SQL) {
  return tx
    .select({
      id: c.id,
      projectId: c.hostTag,
      projectName: projects.name,
      title: c.title,
      status: c.status,
      routerState: c.routerState,
      routerReason: c.routerReason,
      routerStateSince: c.routerStateSince,
      createdAt: c.createdAt,
      endedAt: c.endedAt,
    })
    .from(c)
    .innerJoin(projects, eq(projects.id, c.hostTag))
    .where(where)
    .all();
}

type Source = ReturnType<typeof sources>[number];

function batches<T, U>(rows: T[], read: (batch: T[]) => U[]) {
  const result: U[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    for (const item of read(rows.slice(i, i + 500))) result.push(item);
  }
  return result;
}

function attention(tx: Tx, rows: Source[]) {
  return new Map(
    batches(
      rows.filter((r) => r.status === 'open'),
      (batch) => [
        ...attentionByCoordinator(
          tx,
          batch.map((row) => ({ id: row.id, since: row.routerStateSince, needsUser: routerRowNeedsUser(row) })),
        ),
      ],
    ),
  );
}

export function attentionRows(tx: Tx, projectId?: string): DeckAttentionRow[] {
  const open = sources(tx, and(eq(c.status, 'open'), projectId === undefined ? undefined : eq(c.hostTag, projectId)));
  const events = attention(tx, open);
  return open
    .flatMap((row) =>
      (events.get(row.id) ?? []).map((event) => ({
        coordinatorId: row.id,
        coordinatorTitle: row.title,
        projectId: row.projectId,
        projectName: row.projectName,
        router: routerSummary(row),
        ...event,
      })),
    )
    .sort(
      (a, b) =>
        a.since.localeCompare(b.since) ||
        a.coordinatorId.localeCompare(b.coordinatorId) ||
        a.kind.localeCompare(b.kind) ||
        ('n' in a && 'n' in b ? a.n - b.n : 0),
    );
}

function workers(tx: Tx, ids: string[], failureCap: number) {
  const w = crdWorkers;
  // The latest registration, even for a switched Worker. No per-Worker proxy reads.
  const active = batches(ids, (batch) =>
    tx
      .select({
        id: w.coordinatorId,
        streak: w.failStreak,
        registration: registrations,
      })
      .from(w)
      .leftJoin(
        registrations,
        and(
          eq(w.coordinatorId, registrations.coordinatorId),
          eq(w.name, registrations.name),
          eq(
            registrations.n,
            sql<number>`(select max(r.n) from crd_worker_sessions r where r.coordinator_id = ${w.coordinatorId} and r.name = ${w.name})`,
          ),
        ),
      )
      .where(and(inArray(w.coordinatorId, batch), eq(w.status, 'active')))
      .all(),
  );
  const facts = runnableSessionFacts(
    tx,
    active.flatMap((row) => (row.registration ? [row.registration.sessionId] : [])),
  );
  const counts = new Map<string, { activeWorkerCount: number; workingWorkerCount: number }>();
  for (const { id, registration, streak } of active) {
    const count = counts.get(id) ?? { activeWorkerCount: 0, workingWorkerCount: 0 };
    count.activeWorkerCount++;
    const state = registration && facts.get(registration.sessionId);
    if (registration && state && workerIsWorking(registration, state, streak, failureCap)) count.workingWorkerCount++;
    counts.set(id, count);
  }
  return counts;
}

function references(tx: Tx, rows: Source[], failureCap: number = DEFAULTS.workerFailureCap) {
  const events = attention(tx, rows);
  const counts = workers(
    tx,
    rows.map((r) => r.id),
    failureCap,
  );
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        title: row.title,
        state: row.status,
        router: routerSummary(row),
        routerNeedsUser: routerRowNeedsUser(row),
        attentionCount: events.get(row.id)?.length ?? 0,
        activeWorkerCount: counts.get(row.id)?.activeWorkerCount ?? 0,
        workingWorkerCount: counts.get(row.id)?.workingWorkerCount ?? 0,
      } satisfies DeckCoordinatorRef,
    ]),
  );
}

/** At most a page of Issues, or one drawer. Check project equality even for imported data. */
export function linkedCoordinators(tx: Tx, ids: string[], includeEnded: boolean, failureCap?: number) {
  const byIssue = new Map<string, DeckCoordinatorRef[]>();
  if (!ids.length) return byIssue;
  // Filter status after the lookup. A status predicate here makes SQLite start with every
  // open Coordinator and every Issue in its project instead of the page's reverse index.
  const pairs = tx
    .select({ issueId: links.issueId, id: links.coordinatorId, status: c.status })
    .from(links)
    .innerJoin(issues, eq(issues.id, links.issueId))
    .innerJoin(c, and(eq(c.id, links.coordinatorId), eq(c.hostTag, issues.projectId)))
    .where(inArray(links.issueId, ids))
    .orderBy(c.createdAt, c.id)
    .all()
    .filter((link) => includeEnded || link.status === 'open');
  const rows = batches([...new Set(pairs.map((p) => p.id))], (batch) => sources(tx, inArray(c.id, batch)));
  const refs = references(tx, rows, failureCap);
  for (const [issueId, group] of Map.groupBy(pairs, (p) => p.issueId))
    byIssue.set(
      issueId,
      group.map((p) => refs.get(p.id)!),
    );
  return byIssue;
}

function linkedIssues(tx: Tx, ids: string[]) {
  const rows = batches(ids, (batch) =>
    tx
      .select({
        coordinatorId: links.coordinatorId,
        id: issues.id,
        title: issues.title,
        number: issues.number,
      })
      .from(links)
      .innerJoin(c, eq(c.id, links.coordinatorId))
      .innerJoin(issues, and(eq(issues.id, links.issueId), eq(issues.projectId, c.hostTag)))
      .where(inArray(links.coordinatorId, batch))
      .orderBy(links.position)
      .all(),
  );
  const byCoordinator = new Map<string, DeckIssueRef[]>();
  for (const [id, group] of Map.groupBy(rows, (row) => row.coordinatorId))
    byCoordinator.set(
      id,
      group.map(({ id, title, number }) => ({ id, title, number })),
    );
  return byCoordinator;
}

function threadSummaries(tx: Tx, ids: string[]) {
  // SQLite picks the bare at column from the unique max(seq) row. Activity on Home follows seq,
  // even when the clock moved backwards. The project watermark instead uses max(at).
  const e = crdEntries;
  const rows = batches(ids, (batch) =>
    tx
      .select({
        id: e.coordinatorId,
        lastSeq: sql<number>`max(${e.seq})`,
        at: e.at,
        started: sql<number>`sum(${e.kind} = 'user.message')`,
      })
      .from(e)
      .where(inArray(e.coordinatorId, batch))
      .groupBy(e.coordinatorId)
      .all(),
  );
  return new Map(rows.map((row) => [row.id, row]));
}

export function coordinatorRows(tx: Tx, projectId: string | undefined, now: Date, failureCap?: number) {
  const window = 7 * 86400000;
  const selected = sources(
    tx,
    and(
      projectId === undefined ? undefined : eq(c.hostTag, projectId),
      or(
        eq(c.status, 'open'),
        and(
          eq(c.status, 'ended'),
          gt(c.endedAt, new Date(+now - window).toISOString()),
          lte(c.endedAt, now.toISOString()),
        ),
      ),
    ),
  );
  const refs = references(tx, selected, failureCap);
  const ids = selected.map((r) => r.id);
  const issuesById = linkedIssues(tx, ids);
  const threads = threadSummaries(tx, ids);
  const rows: DeckCoordinatorRow[] = selected.map(({ id, projectId, projectName, createdAt, endedAt }) => ({
    ...refs.get(id)!,
    projectId,
    projectName,
    createdAt,
    endedAt,
    issues: issuesById.get(id) ?? [],
    started: !!threads.get(id)?.started,
    lastActivityAt: threads.get(id)?.at ?? null,
  }));
  const time = (r: DeckCoordinatorRow) => r.endedAt ?? r.lastActivityAt ?? r.createdAt;
  rows.sort(
    (a, b) =>
      Number(a.state === 'ended') - Number(b.state === 'ended') ||
      time(b).localeCompare(time(a)) ||
      a.id.localeCompare(b.id),
  );
  const earliest = rows.at(-1)?.endedAt;
  return { rows, nextChangeAt: earliest ? new Date(Date.parse(earliest) + window).toISOString() : null };
}
