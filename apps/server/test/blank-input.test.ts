import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issues } from '../src/db/schema.ts';
import { createIssue, createProject, getIssue, getItems, startSession, startTestServer } from './support/harness.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import type { TestServer } from './support/harness.ts';
import { byEngine } from './support/differences.ts';
import { firstGiven, given, issueService, runEngine, startedBy } from './support/engine.ts';
import { stopsSessions, turnEnds } from './support/queue.ts';

/** The user stops it: the session ended, resumable. */
async function stoppedByUser(server: TestServer, dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  stopsSessions(dispatcher);
  await turnEnds(dispatcher, sessionId);
  await issueService(server).stopSession(sessionId);
}

// Text the user has to fill in is refused when it holds nothing but whitespace: no character
// matches /\S/. The check only judges; what is saved and sent is exactly what the user wrote.

/** Spaces, line breaks, tabs, a no-break space and an ideographic space, alone and mixed. */
const BLANKS = [' ', '\n', '\t', ' \n\t \n', ' ', '　'];

async function setup() {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  const project = await createProject(server);
  return { server, dispatcher, project };
}

function expectRefused(response: { status: number; body: any }, field: string, label: string) {
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('invalid_request');
  expect(response.body.error.message).toContain(label);
  expect(response.body.error.message).toContain(field);
}

const newIssue = { title: '登录接口', description: '给项目加上登录接口', workspace: 'main' };

describe('创建 Issue：标题、描述、额外验收要求只有空白时拒绝', () => {
  it.each([
    ['title', '标题'],
    ['description', '描述'],
    ['extraRequirements', '额外验收要求'],
  ])('%s 只有空白时返回 400，指出是哪个字段，什么都不保存', async (field, label) => {
    const { server, dispatcher, project } = await setup();

    for (const blank of BLANKS) {
      const response = await server.api.post(`/api/projects/${project.id}/issues`, {
        ...newIssue,
        [field]: blank,
        start: true,
      });
      expectRefused(response, field, label);
    }

    expect((await server.api.get(`/api/projects/${project.id}/issues`)).body.issues).toEqual([]);
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
  });

  it('额外验收要求为空字符串时也拒绝，不悄悄当成没填', async () => {
    const { server, project } = await setup();

    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      ...newIssue,
      extraRequirements: '',
    });

    expectRefused(response, 'extraRequirements', '额外验收要求');
  });

  it('额外验收要求为 null 或不填，表示没有设置', async () => {
    const { server, project } = await setup();

    const explicit = await createIssue(server, project.id, { extraRequirements: null });
    const omitted = await createIssue(server, project.id);

    expect(explicit.run.extraRequirements).toBeNull();
    expect(omitted.run.extraRequirements).toBeNull();
  });

  it('有内容的文字原样保存：首尾空白、空行一个字符都不改', async () => {
    const { server, project } = await setup();
    const fields = {
      title: '  登录接口\n',
      description: '\n\n  给项目加上登录接口\t\n',
      extraRequirements: '  有测试  \n\n',
    };

    const issue = await createIssue(server, project.id, fields);

    expect(await getIssue(server, issue.id)).toMatchObject({
      title: fields.title, description: fields.description, run: { extraRequirements: fields.extraRequirements },
    });
  });

  it('零宽字符不算空白（有意的简化）', async () => {
    const { server, project } = await setup();

    const issue = await createIssue(server, project.id, { title: '​' });

    expect(issue.title).toBe('​');
  });
});

describe('修改草稿：标题、描述、额外验收要求只有空白时拒绝', () => {
  it.each([
    ['title', '标题', [...BLANKS, '']],
    // An empty description is allowed on a draft; see below.
    ['description', '描述', BLANKS],
    ['extraRequirements', '额外验收要求', [...BLANKS, '']],
  ])('%s 改成只有空白时返回 400，草稿不变', async (field, label, blanks) => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id, { extraRequirements: '有测试' });

    for (const blank of blanks) {
      const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { [field]: blank });
      expectRefused(response, field, label);
    }

    expect(await getIssue(server, issue.id)).toMatchObject({
      title: '登录接口',
      description: '给项目加上登录接口',
      revision: issue.revision,
      run: { extraRequirements: '有测试' },
    });
  });

  it('额外验收要求可以改回 null', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id, { extraRequirements: '有测试' });

    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { extraRequirements: null });

    expect(response.status).toBe(200);
    expect(response.body.issue.run.extraRequirements).toBeNull();
  });

  it('规则之前保存的只有空白的标题留在数据库里，修改时要求改掉', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id);
    server.runtime.db.update(issues).set({ title: '  ' }).where(eq(issues.id, issue.id)).run();

    expect((await getIssue(server, issue.id)).title).toBe('  ');
    const unchanged = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { title: '  ', description: '新内容' });
    expectRefused(unchanged, 'title', '标题');
    const fixed = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { title: '登录接口', description: '新内容' });
    expect(fixed.status).toBe(200);
    expect(fixed.body.issue).toMatchObject({ title: '登录接口', description: '新内容' });
  });
});

describe('草稿的描述可以先空着，启动时必须有描述', () => {
  it('存为草稿时描述可以是空字符串', async () => {
    const { server, dispatcher, project } = await setup();

    const issue = await createIssue(server, project.id, { description: '' });

    expect(issue).toMatchObject({ description: '', run: { status: 'draft' } });
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
  });

  it('描述为空时不能创建并启动：返回 400，指出描述，什么都不保存', async () => {
    const { server, dispatcher, project } = await setup();

    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      ...newIssue,
      description: '',
      start: true,
    });

    expectRefused(response, 'description', '描述');
    expect((await server.api.get(`/api/projects/${project.id}/issues`)).body.issues).toEqual([]);
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
  });

  it('修改草稿时可以把描述改回空的', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id);

    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { description: '' });

    expect(response.status).toBe(200);
    expect(response.body.issue.description).toBe('');
  });

  it('描述为空的草稿不能启动：返回 409，不发给 Dispatcher，仍是草稿', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id, { description: '' });

    const response = await server.api.post(`/api/issues/${issue.id}/start`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('issue_not_startable');
    expect(response.body.error.message).toContain('描述');
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
    expect((await getIssue(server, issue.id)).run).toMatchObject({ status: 'draft', session: null });
  });

  it('规则之前保存的只有空白的描述，启动时同样拒绝', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id);
    server.runtime.db.update(issues).set({ description: ' \n ' }).where(eq(issues.id, issue.id)).run();

    const response = await server.api.post(`/api/issues/${issue.id}/start`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('issue_not_startable');
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
  });

  it('补上描述之后可以启动，发出去的就是这段描述', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id, { description: '' });
    await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { description: '\n给项目加上登录接口 ' });

    const response = await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`), dispatcher);

    expect(response.status).toBe(200);
    expect(response.body.startError).toBeNull();
    expect((await firstGiven(dispatcher, response.body.issue.run.session.id)).text).toBe('\n给项目加上登录接口 ');
  });
});

describe('预览不拦截只有空白的内容', () => {
  it('照常返回会发送的内容，只有空白的额外验收要求和以前一样不附加', async () => {
    const { server } = await setup();

    const blankDescription = await server.api.post('/api/issues/preview', { description: ' \n ' });
    const blankCriteria = await server.api.post('/api/issues/preview', { description: 'a', extraRequirements: ' ' });

    expect(blankDescription.status).toBe(200);
    expect(blankDescription.body.text).toBe(' \n ');
    expect(blankCriteria.status).toBe(200);
    expect(blankCriteria.body.text).toBe('a');
  });
});

describe('消息只有空白时拒绝', () => {
  it('追加消息只有空白时返回 400，不发给 claude，时间线上没有这条消息', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    await firstGiven(dispatcher, sessionId);
    const before = await getItems(server, sessionId);

    for (const blank of BLANKS) {
      const response = await server.api.post(`/api/sessions/${sessionId}/messages`, { text: blank });
      expectRefused(response, 'text', '消息');
    }

    expect(given(dispatcher, sessionId)).toHaveLength(1);
    expect(await getItems(server, sessionId)).toEqual(before);
  });

  it('恢复会话时带的消息只有空白，返回 400，会话不恢复', async () => {
    const server = await startTestServer();
    const running = await startSession(server);
    await stoppedByUser(server, running.dispatcher, running.sessionId);

    for (const blank of [...BLANKS, '']) {
      const response = await server.api.post(`/api/sessions/${running.sessionId}/resume`, { text: blank });
      expectRefused(response, 'text', '消息');
    }

    expect(running.dispatcher.commandsNamed('session.start')).toHaveLength(1);
    expect((await getIssue(server, running.issue.id)).run.session).toMatchObject({ status: 'ended', canResume: true });
  });

  it('恢复会话时不带消息仍然可以', async () => {
    const server = await startTestServer();
    const running = await startSession(server);
    await stoppedByUser(server, running.dispatcher, running.sessionId);

    const response = await server.api.post(`/api/sessions/${running.sessionId}/resume`, {});

    // On the device engine words bring a session back; without them there is nothing to start it with.
    expect(response.status).toBe(byEngine('resume-without-text', { legacy: 200, device: 409 }));
  });
});

describe('项目名称填了但只有空白时拒绝', () => {
  it('返回 400，不去问 Dispatcher', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();

    for (const blank of BLANKS) {
      const response = await server.api.post('/api/projects', { path: '/Users/me/Code/demo', name: blank });
      expectRefused(response, 'name', '项目名称');
    }

    expect(dispatcher.commandsNamed('repo.validate')).toEqual([]);
    expect((await server.api.get('/api/projects')).body.projects).toEqual([]);
  });

  it('不填名称仍然可以，取目录名', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();

    const response = await server.api.post('/api/projects', { path: '/Users/me/Code/demo' });

    expect(response.status).toBe(201);
    expect(response.body.project.name).toBe('demo');
  });

  it('名称的首尾空白原样保存', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();

    const response = await server.api.post('/api/projects', { path: '/Users/me/Code/demo', name: ' 演示 ' });

    expect(response.body.project.name).toBe(' 演示 ');
  });
});
