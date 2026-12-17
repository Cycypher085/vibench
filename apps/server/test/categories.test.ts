import { startedBy } from './support/engine.ts';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { categories } from '../src/db/schema.ts';
import { firstCategoryOfType, moveCard } from '../src/domain/kanban/categories.ts';
import { setRunStatus } from '../src/domain/issue-sessions/runs.ts';
import { closeIssue, reopenIssue } from '../src/domain/issues/core.ts';
import { createIssue, createProject, getIssue, startTestServer, waitFor } from './support/harness.ts';
import { startPayloadOf } from './support/engine.ts';

async function setup() {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  const project = await createProject(server);
  const response = await server.api.get(`/api/projects/${project.id}/categories`);
  const columns = response.body.categories as Array<{ id: string; type: string; name: string; description: string; position: number }>;
  const category = (type: string) => columns.find(c => c.type === type)!;
  const move = (id: string, type: string) => server.api.post(`/api/issues/${id}/move`, { categoryId: category(type).id });
  return { server, dispatcher, project, columns, category, move };
}

describe('项目类别与看板行为', () => {
  it('每个项目种入五个类别，草稿进入 Backlog', async () => {
    const { server, project, columns, category } = await setup();
    expect(columns.map(({ name, type, position, description }) => ({ name, type, position, description }))).toEqual([
      { name: 'Backlog', type: 'backlog', position: 0, description: '还没决定什么时候做。' },
      { name: 'To Do', type: 'todo', position: 1, description: '决定要做，等着启动。' },
      { name: 'In Progress', type: 'in_progress', position: 2, description: '已经启动，Agent 在工作或在等你。' },
      { name: 'In Review', type: 'in_review', position: 3, description: '验证结论等你确认。' },
      { name: 'To Merge', type: 'to_merge', position: 4, description: '等着合回目标分支。' },
      { name: 'Done', type: 'done', position: 5, description: '确认通过。' },
    ]);
    expect(columns.every(c => c.id.startsWith('cat_'))).toBe(true);
    expect((await createIssue(server, project.id)).board.categoryId).toBe(category('backlog').id);
  });

  it('Backlog 和 To Do 双向移动，推送更新，不启动；原地移动不写入', async () => {
    const { server, dispatcher, project, category, move } = await setup();
    const issue = await createIssue(server, project.id);
    const events: any[] = [];
    const unsubscribe = server.runtime.bus.subscribe(e => events.push(e));
    expect((await move(issue.id, 'todo')).body).toMatchObject({ issue: { board: { categoryId: category('todo').id }, run: { status: 'draft' } }, startError: null });
    expect(events.some(e => e.type === 'issue.updated')).toBe(true);
    expect((await move(issue.id, 'backlog')).body.issue.board.categoryId).toBe(issue.board.categoryId);
    const before = await getIssue(server, issue.id);
    events.length = 0;
    expect((await move(issue.id, 'backlog')).body.issue).toEqual(before);
    expect(events).toEqual([]);
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
    unsubscribe();
  });

  it.each(['backlog', 'todo'])('%s 拖入 In Progress 与启动按钮发送同一个原文', async (from) => {
    const { server, dispatcher, project, category, move } = await setup();
    const issue = await createIssue(server, project.id, { description: '\n  原文  \n', extraRequirements: '  保留空白\n' });
    await move(issue.id, from);
    const preview = await server.api.get(`/api/issues/${issue.id}/preview`);
    const result = await startedBy(server, move(issue.id, 'in_progress'));
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ issue: { board: { categoryId: category('in_progress').id }, run: { status: 'running' } }, startError: null });
    expect(dispatcher.commandsNamed('session.start')).toHaveLength(1);
    expect(startPayloadOf(dispatcher).prompt).toBe(preview.body.text);
  });

  it('拖动到第二个 In Progress 列，启动后落在指定列', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id);
    const timestamp = server.clock.now().toISOString();
    server.runtime.db.insert(categories).values({
      id: 'another', projectId: project.id, type: 'in_progress', name: '第二列', description: '',
      position: 12, createdAt: timestamp, updatedAt: timestamp,
    }).run();
    const result = await startedBy(server, server.api.post(`/api/issues/${issue.id}/move`, { categoryId: 'another' }));
    expect(result.body.issue).toMatchObject({ board: { categoryId: 'another' }, run: { status: 'running' } });
    expect((await getIssue(server, issue.id)).board.categoryId).toBe('another');
  });

  it('离线时不改状态和类别', async () => {
    const { server, dispatcher, project, move } = await setup();
    const issue = await createIssue(server, project.id);
    await dispatcher.close();
    await waitFor(() => !server.runtime.gateway.isOnline(project.deviceId));
    const result = await move(issue.id, 'in_progress');
    expect(result.body.startError.code).toBe('dispatcher_offline');
    expect(result.body.issue).toEqual(issue);
  });

  it('启动失败保留在 In Progress 并显示 error', async () => {
    const { server, dispatcher, project, category, move } = await setup();
    const issue = await createIssue(server, project.id);
    dispatcher.replyWith('session.start', 'result.session.start.error');
    const result = await move(issue.id, 'in_progress');
    expect(result.body.startError).not.toBeNull();
    expect(result.body.issue).toMatchObject({ board: { categoryId: category('in_progress').id }, run: { status: 'error' } });
  });

  it('启动按钮和创建即启动也归到 In Progress', async () => {
    const { server, project, category } = await setup();
    const draft = await createIssue(server, project.id);
    expect((await startedBy(server, server.api.post(`/api/issues/${draft.id}/start`))).body.issue.board.categoryId).toBe(category('in_progress').id);
    expect((await startedBy(server, createIssue(server, project.id, { start: true }))).board.categoryId).toBe(category('in_progress').id);
  });

  it('草稿不能进入 In Review 或 Done，空描述不能启动，启动后不能换列', async () => {
    const { server, project, move } = await setup();
    const draft = await createIssue(server, project.id, { description: '' });
    for (const type of ['in_review', 'done']) {
      const result = await move(draft.id, type);
      expect(result.status).toBe(409);
      expect(result.body.error.code).toBe('issue_not_movable');
    }
    expect((await move(draft.id, 'in_progress')).status).toBe(409);
    const started = await startedBy(server, createIssue(server, project.id, { start: true }));
    expect((await move(started.id, 'todo')).body.error.code).toBe('issue_not_movable');
    expect((await move(started.id, 'in_progress')).status).toBe(200);
  });

  it('不能使用不存在或其他项目的类别', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id);
    const other = await createProject(server, '/code/other');
    const foreign = (await server.api.get(`/api/projects/${other.id}/categories`)).body.categories[0];
    for (const categoryId of ['cat_missing', foreign.id]) {
      const result = await server.api.post(`/api/issues/${issue.id}/move`, { categoryId });
      expect(result.status).toBe(400);
      expect(result.body.error.code).toBe('invalid_request');
    }
  });

  it('状态变化按类型调整类别，保留符合类型的自定义类别，按 position 选择第一个', async () => {
    const { server, project, category } = await setup();
    const issue = await createIssue(server, project.id);
    const db = server.runtime.db;
    const timestamp = server.clock.now().toISOString();
    db.transaction(tx => {
      tx.insert(categories).values({ id: 'cat_review_first', projectId: project.id, name: '验证', type: 'in_review', description: '检查', position: -1, createdAt: timestamp, updatedAt: timestamp }).run();
      setRunStatus(tx, issue.id, { status: 'pending_acceptance', errorText: null }, timestamp);
    });
    expect((await getIssue(server, issue.id)).board.categoryId).toBe('cat_review_first');
    db.transaction(tx => {
      setRunStatus(tx, issue.id, { status: 'done', errorText: null }, timestamp);
      closeIssue(tx, issue.id, 'done', timestamp);
    });
    expect((await getIssue(server, issue.id)).board.categoryId).toBe(category('done').id);
    for (const status of ['waiting', 'running', 'needs_attention', 'error', 'cancelled', 'draft'] as const) {
      db.transaction((tx) => {
        setRunStatus(tx, issue.id, { status, errorText: null }, timestamp);
        if (status === 'cancelled') closeIssue(tx, issue.id, 'dropped', timestamp);
        else reopenIssue(tx, issue.id, timestamp);
      });
      expect((await getIssue(server, issue.id)).board.categoryId).toBe(category(status === 'draft' ? 'backlog' : status === 'cancelled' ? 'done' : 'in_progress').id);
    }
    db.transaction(tx => {
      moveCard(tx, issue.id, category('todo').id, timestamp);
      setRunStatus(tx, issue.id, { status: 'draft', errorText: null }, timestamp);
    });
    expect((await getIssue(server, issue.id)).board.categoryId).toBe(category('todo').id);
    db.delete(categories).where(eq(categories.id, 'cat_review_first')).run();
    expect(firstCategoryOfType(db, project.id, 'in_review').id).toBe(category('in_review').id);
    expect(() => firstCategoryOfType(db, 'missing', 'todo')).toThrow();
  });
});
