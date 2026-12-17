import { expect, it } from '@vibench/test-kit';
import { crdCoordinators } from '@vibench/coordinator';
import { eq } from 'drizzle-orm';
import { coordinatorIssues, issueActivities, issues, type IssueState } from '../src/db/schema.ts';
import { deckStartIssues, linkDeckIssues, recordDeckLifecycle } from '../src/domain/deck/relations.ts';
import { createDeckIssue, setDeckPlanned, setDeckState } from '../src/domain/deck/issue-writes.ts';
import { clearLifecycleActivities } from '../src/domain/issues/activities.ts';
import { requireIssue } from '../src/domain/issues/core.ts';
import { ownerUserId } from '../src/domain/queries.ts';
import { seedCoordinator } from './support/deck-link.ts';
import { createProject } from './support/harness.ts';
import { history } from './support/issue-state.ts';
import { bench } from './support/queue.ts';

const offsets = { firstSeq: 3, prefixEnd: 15, userTextStart: 17 };

async function setup() {
  const b = await bench();
  const { db, server } = b;
  server.clock.freeze();
  const now = server.clock.now;
  const user = ownerUserId(db);
  const projects: string[] = [b.project.id, (await createProject(server, '/Users/me/Code/other')).id];
  const groups = projects.map((projectId, p) => {
    const ids = [1, 2, 3].map(n => db.transaction(tx =>
      createDeckIssue(tx, { projectId, title: '题 ' + n, description: '' }, user, now())).issue.id);
    const coordinators = [1, 2].map(n => seedCoordinator(db, projectId, 'crd_' + p + n).coordinatorId);
    return { projectId, ids, coordinators };
  });
  const state = (id: string, state: IssueState) => db.transaction(tx =>
    setDeckState(tx, id, { state, expectedUpdatedAt: requireIssue(tx, id).updatedAt }, now(), server.runtime.issueSessions.isAdmitting));
  return { ...b, groups, state, now };
}

it('按标签顺序关联，拒绝重复、缺失、跨项目与追加，已关闭的也记。生命周期失败和首条失败整体回滚', async () => {
  const { db, server, groups, now, state, pushes } = await setup();
  const { projectId, ids, coordinators } = groups[0]!;
  const c = coordinators[0]!;
  const at = now().toISOString();
  const selected = [ids[2]!, ids[0]!];
  state(selected[0]!, 'done');
  const refs = deckStartIssues(db, projectId, selected);
  expect(refs.map(r => r.number)).toEqual([3, 1]);
  for (const bad of [[ids[0]!, ids[0]!], ['missing'], [groups[1]!.ids[0]!]])
    expect(() => deckStartIssues(db, projectId, bad)).toThrow(expect.objectContaining({ code: 'invalid_request' }));
  const snapshot = () => [db.select().from(coordinatorIssues).all(), db.select().from(issueActivities).all(), pushes.length];
  const before = snapshot();
  expect(() => db.transaction(tx => {
    linkDeckIssues(tx, c, refs, offsets, at);
    throw new Error('rollback');
  })).toThrow('rollback');
  expect(snapshot()).toEqual(before);
  const events = db.transaction(tx => linkDeckIssues(tx, c, refs, offsets, at));
  expect(events.map(e => e.type)).toEqual(['issue.activity.updated', 'issue.activity.updated', 'deck.changed']);
  expect(events.at(-1)).toEqual({ type: 'deck.changed', projectId, issueIds: selected, coordinatorId: c });
  const links = db.select().from(coordinatorIssues).orderBy(coordinatorIssues.position).all();
  expect(links).toEqual(selected.map((issueId, position) => ({ ...offsets, coordinatorId: c, issueId, position, createdAt: at })));
  expect(() => db.transaction(tx => linkDeckIssues(tx, c, refs, offsets, at))).toThrow();
  expect(() => db.transaction(tx => linkDeckIssues(tx, c, deckStartIssues(tx, projectId, [ids[1]!]), offsets, at))).toThrow();
  expect(() => db.transaction(tx => linkDeckIssues(tx, groups[1]!.coordinators[0]!, refs, offsets, at))).toThrow();
  const linked = snapshot();
  db.$client.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON issue_activities
    WHEN NEW.kind='coordinator_ended' AND NEW.issueId='${selected[1]}'
    BEGIN SELECT RAISE(ABORT, 'stop'); END`);
  expect(() => db.transaction(tx => recordDeckLifecycle(tx, c, 'end', at))).toThrow();
  expect(snapshot()).toEqual(linked);
  db.$client.exec('DROP TRIGGER fail_second');
  db.update(crdCoordinators).set({ title: '新标题' }).where(eq(crdCoordinators.id, c)).run();
  for (const action of ['end', 'reopen', 'end'] as const) {
    server.clock.advance(1);
    const stamp = now().toISOString();
    const result = db.transaction(tx => recordDeckLifecycle(tx, c, action, stamp));
    expect(result).toHaveLength(3);
    for (const id of selected) expect(history(server, id).own.at(-1)).toMatchObject({
      createdAt: stamp, data: { coordinatorId: c, title: '新标题' },
    });
  }
  expect(clearLifecycleActivities(db, selected[0]!)).toEqual([]);
  const rows = history(server, selected[0]!).own;
  expect(rows.map(a => a.kind)).toEqual(['created', 'state_changed', 'coordinator_started', 'coordinator_ended', 'coordinator_started', 'coordinator_ended']);
  expect(rows[2]?.data).toMatchObject({ reopened: false, title: '原题' });
  expect(rows[4]?.data).toMatchObject({ reopened: true });
  expect(recordDeckLifecycle(db, coordinators[1]!, 'end', at)).toEqual([
    { type: 'deck.changed', projectId, coordinatorId: coordinators[1], issueIds: [] },
  ]);
});

it('固定种子多项目多对多，重复三态与标记只记实变，生命周期逐条追加，关系、作者和 Issue 独立', async () => {
  const { groups, db, now, state, server } = await setup();
  let seed = 20261213;
  const pick = <T>(values: readonly T[]) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return values[(seed >>> 16) % values.length]!;
  };
  const actions = new Map<string, string[]>();
  const next = new Map<string, 'end' | 'reopen'>();
  const links = new Map<string, string[]>();
  for (const { projectId, ids, coordinators } of groups) {
    for (const id of ids) actions.set(id, ['created']);
    for (const [n, c] of coordinators.entries()) {
      const selected = ids.slice(n, n + 2);
      links.set(c, selected);
      next.set(c, 'end');
      db.transaction(tx => linkDeckIssues(tx, c, deckStartIssues(tx, projectId, selected), offsets, now().toISOString()));
      for (const id of selected) actions.get(id)!.push('coordinator_started');
    }
  }
  const initial = db.select().from(coordinatorIssues).all();
  expect(initial).toHaveLength(8);
  for (let i = 0; i < 70; i++) {
    const group = pick(groups);
    const id = pick(group.ids);
    const prior = requireIssue(db, id);
    const kind = pick(['flag', 'lifecycle', 'state', 'state'] as const);
    if (kind === 'state') {
      const to = pick(['done', 'open', 'dropped'] as const);
      expect(state(id, to).changed).toBe(to !== prior.state);
      if (to !== prior.state) actions.get(id)!.push('state_changed');
    } else if (kind === 'flag') {
      const planned = pick([true, false]);
      const change = db.transaction(tx => setDeckPlanned(tx, id, { planned, expectedUpdatedAt: prior.updatedAt }, now()));
      expect(change.changed).toBe(planned !== prior.planned);
    } else {
      const c = pick(group.coordinators);
      const action = next.get(c)!;
      const before = db.select().from(issues).all();
      db.transaction(tx => recordDeckLifecycle(tx, c, action, now().toISOString()));
      expect(db.select().from(issues).all()).toEqual(before);
      next.set(c, action === 'end' ? 'reopen' : 'end');
      for (const linked of links.get(c)!) actions.get(linked)!.push(action === 'end' ? 'coordinator_ended' : 'coordinator_started');
    }
  }
  expect(db.select().from(coordinatorIssues).all()).toEqual(initial);
  for (const [id, expected] of actions) expect(history(server, id).own.map(a => a.kind)).toEqual(expected);
});
