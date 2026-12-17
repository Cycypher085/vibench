import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { crdCoordinators } from '@vibench/coordinator';
import type { DeckUpdateIssueInput, IssueState } from '@vibench/http';
import { attachmentUploads, coordinatorIssues, files, issueRuns, issues, projects } from '../src/db/schema.ts';
import { createDeckIssue, setCoordinatorIssueState, setDeckPlanned, setDeckState, updateDeckIssue } from '../src/domain/deck/issue-writes.ts';
import { creationReceipt } from '../src/domain/issues/activities.ts';
import { stageUpload } from '../src/domain/issues/attachments.ts';
import { requireIssue } from '../src/domain/issues/core.ts';
import { issueView } from '../src/domain/issue-views/issue.ts';
import { listActivities } from '../src/domain/issue-views/activities.ts';
import { firstCategoryOfType, placementOf } from '../src/domain/kanban/categories.ts';
import { ownerUserId } from '../src/domain/queries.ts';
import { IssueService } from '../src/domain/issue-service.ts';
import { WorktreeService } from '../src/domain/issue-sessions/worktrees.ts';
import { consoleLogger } from '../src/logger.ts';
import { createProject } from './support/harness.ts';
import { history } from './support/issue-state.ts';
import { seedCoordinator } from './support/deck-link.ts';
import { bench, holding } from './support/queue.ts';

const error = (code: string) => expect.objectContaining({ code });

async function setup() {
  const b = await bench();
  const { db, server } = b;
  server.clock.freeze();
  const now = server.clock.now;
  const { bus, gateway, issueSessions: { isAdmitting } } = server.runtime;
  const user = ownerUserId(db);
  const projectId: string = b.project.id;
  const input = { projectId, title: '  想法  ', description: '' };
  const create = (attachments: string[] = []) =>
    db.transaction(tx => createDeckIssue(tx, { ...input, attachments }, user, now()));
  const edit = (id: string, changes: DeckUpdateIssueInput) =>
    db.transaction(tx => updateDeckIssue(tx, id, changes, user, now()));
  const state = (id: string, state: IssueState, expectedUpdatedAt = requireIssue(db, id).updatedAt) =>
    db.transaction(tx => setDeckState(tx, id, { state, expectedUpdatedAt }, now(), isAdmitting));
  const upload = (name: string, ownerId = user, bytes = 'file') =>
    stageUpload(db, { name, ownerId, bytes: Buffer.from(bytes), width: null, height: null }, now()).id;
  const old = new IssueService(db, bus, now, new WorktreeService(db, gateway, bus, now, consoleLogger, issueView));
  return { ...b, user, input, projectId, now, isAdmitting, create, edit, state, upload, old };
}

it('记事保留原文、附件和顺序，创建后推完整快照，重复写与过期条件不更新', async () => {
  const b = await setup();
  const { db, input, projectId, now, isAdmitting } = b;
  const { issue, events } = b.create([b.upload('A')]);
  const { id, updatedAt } = issue;
  expect(issue).toEqual({ id, number: 1, state: 'open', planned: false, projectId, updatedAt: now().toISOString(), endedAt: null });
  const view = issueView(db, id);
  expect(view).toMatchObject({ ...input, attachments: [{ name: 'A' }], board: { categoryId: firstCategoryOfType(db, projectId, 'backlog').id } });
  expect(events).toContainEqual({ type: 'issue.updated', issue: view });
  expect(events).toContainEqual({ type: 'deck.changed', projectId, issueIds: [id] });
  expect(history(b.server, id).own.map(a => a.data)).toEqual([{ title: input.title, description: '', extraRequirements: null }]);
  const flag = (planned: boolean) => db.transaction(tx => setDeckPlanned(tx, id, { expectedUpdatedAt: updatedAt, planned }, now()));
  expect(flag(false)).toEqual({ issue, changed: false, events: [] });
  const placement = placementOf(db, id);
  const marked = flag(true);
  expect(placementOf(db, id)).toEqual(placement);
  expect(marked.issue.updatedAt > updatedAt).toBe(true);
  expect(marked.events.map(e => e.type)).toEqual(['issue.updated', 'deck.changed']);
  expect(() => flag(true)).toThrow(error('issue_edit_conflict'));
  expect(() => b.state(id, 'done', updatedAt)).toThrow(error('issue_edit_conflict'));
  expect(() => db.transaction(tx => setDeckState(tx, 'missing', { expectedUpdatedAt: updatedAt, state: 'done' }, now(), isAdmitting))).toThrow(error('not_found'));
  b.old.addComment(id, '  原文\n');
  const closed = b.state(id, 'done');
  b.server.clock.advance(1000);
  expect(b.state(id, 'done')).toEqual({ issue: closed.issue, changed: false, events: [] });
  const dropped = b.state(id, 'dropped');
  expect(dropped.issue.endedAt).toBe(now().toISOString());
  expect(b.state(id, 'open').issue).toMatchObject({ endedAt: null, planned: true });
  const rows = listActivities(db, id);
  expect(rows.map(a => a.kind)).toEqual(['created', 'comment', 'state_changed', 'state_changed', 'state_changed']);
  expect(rows[1]?.data).toMatchObject({ text: '  原文\n' });
  for (const [n, from, to, at] of [[2, 'open', 'done', closed.issue.endedAt], [3, 'done', 'dropped', dropped.issue.endedAt], [4, 'dropped', 'open', now().toISOString()]] as const)
    expect(rows[n]).toMatchObject({ createdAt: at, sessionId: null, sessionItemId: null, attention: null, data: { from, to, by: { type: 'user' } } });
  expect(db.select().from(issueRuns).all()).toEqual([]);
  expect(db.select().from(coordinatorIssues).all()).toEqual([]);
});

it('新旧表单双向并发，冲突不动附件、依赖、执行设置和动态，同名替换也只记一次', async () => {
  const b = await setup();
  const { db, old, user } = b;
  const { id, updatedAt } = b.create([b.upload('A')]).issue;
  const other = b.create().issue;
  const before = issueView(db, id);
  const attachment = before.attachments[0]!.id;
  const edit = {
    expectedUpdatedAt: updatedAt, title: '  标题\n', description: ' 内容\n', dependsOn: [other.id],
    attachments: [attachment, b.upload('B')],
  };
  const first = b.edit(id, edit);
  expect(first.events.map(e => e.type).sort()).toEqual(['deck.changed', 'issue.activity.updated', 'issue.updated']);
  const current = issueView(db, id);
  expect(current).toMatchObject({ title: edit.title, description: edit.description, dependsOn: [other.id], attachments: [{ name: 'A' }, { name: 'B' }] });
  expect(() => old.update(id, { expectedRevision: before.revision, description: '旧', attachments: [], dependsOn: [], planMode: false }, user))
    .toThrow(error('issue_edit_conflict'));
  expect(issueView(db, id)).toEqual(current);
  const saved = old.update(id, { expectedRevision: current.revision, description: '又改了' }, user);
  const upload = b.upload('B', user, 'new');
  const snapshot = () => [issueView(db, id), history(b.server, id), db.select().from(attachmentUploads).all(), db.select().from(files).all(), b.pushes.length];
  const latest = snapshot();
  expect(() => b.edit(id, { expectedUpdatedAt: first.issue.updatedAt, dependsOn: [], attachments: [upload] })).toThrow(error('issue_edit_conflict'));
  expect(snapshot()).toEqual(latest);
  const expectedUpdatedAt = saved.updatedAt;
  expect(b.edit(id, { ...edit, expectedUpdatedAt, description: saved.description, attachments: saved.attachments.map(a => a.id) }).changed).toBe(false);
  const result = b.edit(id, { expectedUpdatedAt, attachments: [attachment, upload] });
  expect(result.changed).toBe(true);
  expect(issueView(db, id).attachments[1]!.id).not.toBe(saved.attachments[1]!.id);
  const edits = history(b.server, id).own.filter(a => a.kind === 'edited');
  expect(edits.map(a => a.data)).toMatchObject([
    { changes: [{ field: 'title' }, { field: 'description' }, { field: 'dependsOn', after: [{ id: other.id }] }, { field: 'attachments' }] },
    { changes: [{ field: 'description' }] },
    { changes: [{ field: 'attachments', before: ['A', 'B'], after: ['A', 'B'] }] },
  ]);
  expect(db.select().from(issueRuns).all()).toEqual([]);
});

it('越权、空标题、重复消费、跨项目依赖、循环和末尾异常都不漏写入或推送', async () => {
  const b = await setup();
  const { db, projectId, input, now, user } = b;
  const foreign = await createProject(b.server, '/Users/me/Code/other');
  const other = db.transaction(tx => createDeckIssue(tx, { ...input, projectId: foreign.id }, user, now())).issue;
  const stranger = b.upload('stranger', 'other');
  expect(() => b.create([stranger])).toThrow(error('attachments_invalid'));
  expect(() => db.transaction(tx => createDeckIssue(tx, { ...input, title: ' \n' }, user, now()))).toThrow(error('invalid_request'));
  const a = b.create([b.upload('A')]).issue;
  expect(a.number).toBe(1);
  const c = b.create().issue;
  b.edit(c.id, { expectedUpdatedAt: c.updatedAt, dependsOn: [a.id] });
  const upload = b.upload('B');
  const snapshot = () => [db.select().from(projects).all(), issueView(db, a.id), history(b.server, a.id),
    db.select().from(files).all(), db.select().from(attachmentUploads).all(), b.pushes.length];
  const before = snapshot();
  const edit = (changes: Partial<DeckUpdateIssueInput>) => b.edit(a.id, { expectedUpdatedAt: a.updatedAt, description: 'changed', ...changes });
  expect(() => edit({ title: '  ' })).toThrow(error('invalid_request'));
  expect(() => edit({ attachments: [stranger] })).toThrow(error('attachments_invalid'));
  expect(() => b.edit(c.id, { expectedUpdatedAt: requireIssue(db, c.id).updatedAt, attachments: [issueView(db, a.id).attachments[0]!.id] })).toThrow(error('attachments_invalid'));
  expect(() => edit({ dependsOn: [other.id] })).toThrow(error('invalid_dependency'));
  expect(() => edit({ dependsOn: [a.id] })).toThrow(error('invalid_dependency'));
  expect(() => edit({ dependsOn: [c.id, c.id] })).toThrow(error('invalid_dependency'));
  expect(() => edit({ dependsOn: [c.id] })).toThrow(error('dependency_cycle'));
  expect(() => db.transaction(tx => {
    updateDeckIssue(tx, a.id, { expectedUpdatedAt: a.updatedAt, attachments: [upload] }, user, now());
    createDeckIssue(tx, { ...input, projectId }, user, now());
    throw new Error('rollback');
  })).toThrow('rollback');
  expect(snapshot()).toEqual(before);
  edit({ attachments: [upload] });
  expect(() => b.create([upload])).toThrow(error('attachments_invalid'));
});

it('Router 和 Worker 作者快照，改名不回填，按项目内编号授权，回执、每会话配额和无自动关联', async () => {
  const b = await setup();
  const { db, projectId, input, user, now, isAdmitting } = b;
  const router = seedCoordinator(db, projectId, 'crd_a');
  const worker = { ...router, worker: '调查', sessionId: 'as_worker' };
  const other = await createProject(b.server, '/Users/me/Code/other');
  const make = (n: number, target = projectId) => db.transaction(tx => createDeckIssue(tx,
    { ...input, description: '原文', projectId: target }, user, now(), worker, 'act_' + n));
  const change = (project: string, number: number) => db.transaction(tx =>
    setCoordinatorIssueState(tx, project, number, 'done', router, now(), isAdmitting));
  expect(() => make(1, other.id)).toThrow(error('not_found'));
  const { id, number } = make(1).issue;
  expect(creationReceipt(db, 'act_1')).toEqual({ number });
  db.transaction(tx => createDeckIssue(tx, { ...input, projectId: other.id }, user, now()));
  expect(() => change(other.id, number)).toThrow(error('not_found'));
  expect(() => change(projectId, 999)).toThrow(error('not_found'));
  const closed = change(projectId, number);
  expect(change(projectId, number)).toEqual({ issue: closed.issue, changed: false, events: [] });
  db.update(crdCoordinators).set({ title: '新标题' }).where(eq(crdCoordinators.id, router.coordinatorId)).run();
  db.transaction(tx => setCoordinatorIssueState(tx, projectId, number, 'open', { ...worker, title: '新标题' }, now(), isAdmitting));
  expect(history(b.server, id).own.map(a => a.data)).toMatchObject([
    { by: worker }, { from: 'open', to: 'done', by: router }, { from: 'done', to: 'open', by: { ...worker, title: '新标题' } },
  ]);
  for (let n = 2; n <= 10; n++) make(n);
  expect(() => make(11)).toThrow(error('issue_limit'));
  expect(db.select().from(issues).all()).toHaveLength(11);
  expect(db.select().from(coordinatorIssues).all()).toEqual([]);
  expect(db.select().from(issueRuns).all()).toEqual([]);
});

it('已经执行的 Issue 仍可从 Deck 改正文，不改已启动的执行', async () => {
  const b = await setup();
  const active = await holding(b);
  b.edit(active.id, { expectedUpdatedAt: active.updatedAt, description: '新说明' });
  expect(issueView(b.db, active.id)).toMatchObject({ description: '新说明', run: active.run });
});
