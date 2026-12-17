import { createHmac } from 'node:crypto';
import { type Delivered, composeLaunch } from '@vibench/prompts';
import { FS_READ_BYTES_MAX } from '@vibench/protocol';
import { describe, expect, it } from '@vibench/test-kit';
import { issueService, startedBy, startedThere, startPayloadOf } from './support/engine.ts';
import { stopsSessions, turnEnds } from './support/queue.ts';
import { FAKE_ATTACHMENT_ROOT, type FakeDispatcher } from './support/fake-dispatcher.ts';
import {
  SECRET,
  createIssue,
  createProject,
  getIssue,
  getItems,
  startTestServer,
  type TestServer,
  waitFor,
} from './support/harness.ts';

// Delivering an issue's attachments when it starts (kb/plans/2026-11-04-issue-attachments.md): the
// copies go to the device before session.start, every placeholder in the first message becomes the
// copy's path, and the images Claude and Codex can take go along natively.

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]);

async function setup() {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  const project = await createProject(server);
  return { server, dispatcher, project };
}

async function upload(server: TestServer, name: string, bytes: Buffer, size?: { width: number; height: number }) {
  const query = new URLSearchParams({
    name,
    ...(size ? { width: String(size.width), height: String(size.height) } : {}),
  });
  const response = await fetch(`${server.url}/api/attachments?${query}`, {
    method: 'POST',
    headers: { ...server.api.headers(), 'content-type': 'application/octet-stream' },
    body: bytes,
  });
  if (response.status !== 201) throw new Error(`upload failed: ${await response.text()}`);
  return ((await response.json()) as any).upload.id as string;
}

/** A draft with these attachments, in the order given. */
async function draft(
  server: TestServer,
  projectId: string,
  description: string,
  files: [string, Buffer, { width: number; height: number }?][],
  input: object = {},
) {
  const attachments = [];
  for (const [name, bytes, size] of files) attachments.push(await upload(server, name, bytes, size));
  return createIssue(server, projectId, { description, attachments, ...input });
}

const pathOf = (issue: any, name: string) =>
  `${FAKE_ATTACHMENT_ROOT}/${issue.id}/${issue.attachments.find((a: any) => a.name === name).id}/${name}`;
const startPayload = (dispatcher: FakeDispatcher) => startPayloadOf(dispatcher);
const SIZE = { width: 1280, height: 800 };

describe('启动时投递附件，第一条消息里的占位符换成路径', () => {
  it('先把每个附件写到设备上，再发 session.start；图片原生附上，其他文件给路径', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '照 ![[design.png]] 改，报错见 ![[server.log]]。', [
      ['design.png', PNG, SIZE],
      ['server.log', Buffer.from('boom\n')],
    ]);
    const started = (await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`))).body;
    expect(started.startError).toBeNull();

    const names = dispatcher.commands
      .map((c) => c.name)
      .filter((n) => n.startsWith('attachment.') || n === 'session.start');
    expect(names).toEqual([
      'attachment.stat',
      'attachment.write',
      'attachment.stat',
      'attachment.write',
      'session.start',
    ]);
    expect(dispatcher.attachments.get(pathOf(issue, 'design.png'))?.bytes).toEqual(PNG);
    const payload = startPayload(dispatcher);
    expect(payload.prompt).toBe(
      `照 [Image #1: ${pathOf(issue, 'design.png')}] 改，报错见 [File: ${pathOf(issue, 'server.log')}]。`,
    );
    expect(payload.images).toEqual([{ path: pathOf(issue, 'design.png'), mime: 'image/png' }]);
  });

  it('时间线上的第一条消息就是发出去的文字', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '看 ![[a.png]]', [['a.png', PNG, SIZE]]);
    const sessionId = (await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`))).body.issue.run.session.id;
    const [first] = await getItems(server, sessionId);
    expect(first).toMatchObject({ kind: 'user_message', text: startPayload(dispatcher).prompt });
  });

  it('同一张图出现两次用同一个编号，image 块只发一次；按出现顺序编号', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '![[b.jpg]] ![[a.png]] ![[b.jpg]]', [
      ['a.png', PNG, SIZE],
      ['b.jpg', JPEG, SIZE],
    ]);
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    const payload = startPayload(dispatcher);
    const [a, b] = [pathOf(issue, 'a.png'), pathOf(issue, 'b.jpg')];
    expect(payload.prompt).toBe(`[Image #1: ${b}] [Image #2: ${a}] [Image #1: ${b}]`);
    expect(payload.images).toEqual([
      { path: b, mime: 'image/jpeg' },
      { path: a, mime: 'image/png' },
    ]);
  });

  it('没在描述里引用的附件列在末尾，原生的图片接着编号', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '看 ![[a.png]]', [
      ['a.png', PNG, SIZE],
      ['notes.txt', Buffer.from('n')],
      ['b.png', PNG, SIZE],
    ]);
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    const payload = startPayload(dispatcher);
    // The package lists the unreferenced ones at the end, the native images numbered on.
    const attached = (name: string, mime: string, native: boolean): Delivered => ({ itemId: name, name, mime, size: 1, path: pathOf(issue, name), native });
    const facts = { issue: { id: '', number: null, title: '', description: '看 ![[a.png]]', extraRequirements: null }, planVersion: null, main: null, projectPath: null, lastVerificationReport: null, reworkNumber: 1 };
    expect(payload.prompt).toBe(composeLaunch({ message: {
      kind: 'initial', initialKind: 'default', planMode: false, designSkills: false, facts,
      attachments: [attached('a.png', 'image/png', true), attached('notes.txt', 'text/plain', false), attached('b.png', 'image/png', true)],
    } }).text);
    expect(payload.images!.map((i: { path: string }) => i.path)).toEqual([pathOf(issue, 'a.png'), pathOf(issue, 'b.png')]);
  });

  it('对不上附件的 ![[...]] 原样发送，首尾空白不动', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '  ![[foo]] ![[A.png]] ![[a.png]]\n', [['a.png', PNG, SIZE]]);
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    expect(startPayload(dispatcher).prompt).toBe(`  ![[foo]] ![[A.png]] [Image #1: ${pathOf(issue, 'a.png')}]\n`);
  });

  it('没有附件时第一条消息就是描述，不带 images，也不发附件命令', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id, { description: '  ![[x.png]] 做事\n' });
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    expect(startPayload(dispatcher).prompt).toBe('  ![[x.png]] 做事\n');
    expect(startPayload(dispatcher)).not.toHaveProperty('images');
    expect(dispatcher.commands.some((c) => c.name.startsWith('attachment.'))).toBe(false);
  });

  it.each([
    ['量不出宽高的图片', PNG, undefined],
    ['超过 8000 像素的图片', PNG, { width: 9000, height: 100 }],
    ['超过 3.75 MiB 的图片', Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]), SIZE],
  ] as const)('%s只给路径：[Image: 路径]，不原生附上', async (_label, bytes, size) => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '看 ![[a.png]]', [['a.png', bytes, size]]);
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    expect(startPayload(dispatcher).prompt).toBe(`看 [Image: ${pathOf(issue, 'a.png')}]`);
    expect(startPayload(dispatcher)).not.toHaveProperty('images');
  });

  it('大文件按 4 MiB 一块依次写入', async () => {
    const { server, dispatcher, project } = await setup();
    const bytes = Buffer.alloc(FS_READ_BYTES_MAX * 2 + 5, 7);
    const issue = await draft(server, project.id, '![[big.bin]]', [['big.bin', bytes]]);
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    const writes = dispatcher
      .commandsNamed('attachment.write')
      .map((c) => [c.payload.offset, Buffer.from(c.payload.base64, 'base64').length]);
    expect(writes).toEqual([
      [0, FS_READ_BYTES_MAX],
      [FS_READ_BYTES_MAX, FS_READ_BYTES_MAX],
      [FS_READ_BYTES_MAX * 2, 5],
    ]);
    expect(dispatcher.attachments.get(pathOf(issue, 'big.bin'))?.bytes.equals(bytes)).toBe(true);
  });

  it('设备上已经有相同的副本时只 stat，不再写', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '![[a.png]]', [['a.png', PNG, SIZE]]);
    dispatcher.attachments.set(pathOf(issue, 'a.png'), {
      sha256: (await import('node:crypto')).createHash('sha256').update(PNG).digest('hex'),
      size: PNG.length,
      bytes: PNG,
    });
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    expect(dispatcher.commandsNamed('attachment.write')).toEqual([]);
    expect(startPayload(dispatcher).images).toHaveLength(1);
  });

  it('plan mode 启动一样处理', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '规划 ![[a.png]]', [['a.png', PNG, SIZE]], { planMode: true });
    await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
    expect(startPayload(dispatcher)).toMatchObject({
      planMode: true,
      prompt: `规划 [Image #1: ${pathOf(issue, 'a.png')}]`,
      images: [{ path: pathOf(issue, 'a.png') }],
    });
  });

  it('投递失败：startError 是 attachment_delivery_failed，不建会话、不发 session.start，Issue 还是草稿', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '![[a.png]]', [['a.png', PNG, SIZE]]);
    // A write error the device does not classify: internal_error, whose detail (an older dispatcher's
    // stack) the server drops (API 45); the OS error is in the message.
    dispatcher.on('attachment.write', () => ({
      kind: 'result',
      name: 'attachment.write',
      ok: false,
      error: {
        code: 'internal_error',
        message: 'ENOSPC: no space left on device, write',
        detail: 'Error: ENOSPC: no space left on device, write\n    at writeSync (node:fs:1:1)',
      },
    }));
    const started = (await server.api.post(`/api/issues/${issue.id}/start`)).body;
    expect(started.startError.code).toBe('attachment_delivery_failed');
    expect(started.startError.message).toBe('附件 a.png 没能放到设备上：ENOSPC: no space left on device, write');
    expect(started.startError).not.toHaveProperty('detail');
    expect(started.issue.run).toMatchObject({ status: 'draft', session: null });
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
  });

  it('重试沿用第一次的文字和图片，副本已在就不再写', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '看 ![[a.png]]', [['a.png', PNG, SIZE]]);
    dispatcher.replyWith('session.start', 'result.session.start.error');
    expect((await server.api.post(`/api/issues/${issue.id}/start`)).body.startError).not.toBeNull();
    const first = startPayload(dispatcher);
    dispatcher.on('session.start', () => 'result.session.start.ok');
    const retried = (await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`))).body;
    expect(retried.startError).toBeNull();
    const second = startPayload(dispatcher);
    expect(second.sessionId).toBe(first.sessionId);
    expect([second.prompt, second.images]).toEqual([first.prompt, first.images]);
    expect(dispatcher.commandsNamed('attachment.write')).toHaveLength(1);
  });
});

describe('同一个 Issue 后面的会话', () => {
  it('新建会话前也把附件补到设备上，补不上不挡启动', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '![[a.png]]', [['a.png', PNG, SIZE]]);
    const sessionId = (await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`), dispatcher)).body.issue.run.session.id;
    await startedThere(dispatcher, sessionId);
    // Its turn over, the user stops it.
    stopsSessions(dispatcher);
    await turnEnds(dispatcher, sessionId);
    await issueService(server).stopSession(sessionId);
    await waitFor(async () => (await getIssue(server, issue.id)).run.session.status !== 'running');
    dispatcher.attachments.clear();
    dispatcher.on('attachment.write', () => ({
      kind: 'result',
      name: 'attachment.write',
      ok: false,
      error: { code: 'internal_error', message: 'disk full' },
    }));
    const body = { name: '复查', goal: '再看一遍', templateId: 'blank', prompt: '再看一遍', agent: 'claude', model: 'claude-opus-5-5' };
    const created = await startedBy(server, server.api.post(`/api/issues/${issue.id}/sessions`, body));
    expect(created.body.startError ?? null).toBeNull();
    const names = dispatcher.commands.map((c) => c.name);
    const lastStart = names.lastIndexOf('session.start');
    expect(names.slice(0, lastStart)).toContain('attachment.write');
    expect(startPayload(dispatcher)).toMatchObject({ prompt: '再看一遍' });
    expect(startPayload(dispatcher)).not.toHaveProperty('images');
  });
});

describe('vibench issue 列出附件和它们在会话设备上的路径', () => {
  function agentIssue(server: TestServer, sessionId: string) {
    const auth = createHmac('sha256', SECRET).update(`vibench-cli:${sessionId}`).digest('base64url');
    return fetch(`${server.url}/agent/v1/issue`, {
      headers: { 'X-Vibench-Session': sessionId, Authorization: `Bearer ${auth}` },
    }).then((r) => r.json() as any);
  }

  it('投递到会话的设备上并返回路径', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '![[a.png]]', [
      ['a.png', PNG, SIZE],
      ['b.log', Buffer.from('b')],
    ]);
    const sessionId = (await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`))).body.issue.run.session.id;
    dispatcher.attachments.clear();
    const { issue: seen } = await agentIssue(server, sessionId);
    expect(seen.attachments).toEqual([
      { name: 'a.png', mime: 'image/png', size: PNG.length, path: pathOf(issue, 'a.png'), error: null },
      { name: 'b.log', mime: 'text/plain', size: 1, path: pathOf(issue, 'b.log'), error: null },
    ]);
    expect(dispatcher.attachments.has(pathOf(issue, 'b.log'))).toBe(true);
  });

  it('单个写不进去时那一个没有路径、带着原因；没有附件是空数组', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '![[a.png]]', [
      ['a.png', PNG, SIZE],
      ['b.log', Buffer.from('b')],
    ]);
    const sessionId = (await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`))).body.issue.run.session.id;
    dispatcher.attachments.clear();
    dispatcher.on('attachment.write', (c) =>
      c.payload.name === 'b.log'
        ? {
            kind: 'result',
            name: 'attachment.write',
            ok: false,
            error: { code: 'internal_error', message: 'disk full' },
          }
        : {
            kind: 'result',
            name: 'attachment.write',
            ok: true,
            payload: { path: pathOf(issue, 'a.png'), complete: true },
          },
    );
    const { issue: seen } = await agentIssue(server, sessionId);
    expect(seen.attachments.map((a: any) => [a.name, a.path, a.error])).toEqual([
      ['a.png', pathOf(issue, 'a.png'), null],
      ['b.log', null, 'disk full'],
    ]);

    // Planning: it starts beside the issue above, which holds the main branch.
    const plain = await createIssue(server, project.id, { description: '做事', planMode: true });
    const plainSession = (await startedBy(server, server.api.post(`/api/issues/${plain.id}/start`))).body.issue.run.session.id;
    expect((await agentIssue(server, plainSession)).issue.attachments).toEqual([]);
  });

  it('设备离线时都没有路径，不报错', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await draft(server, project.id, '![[a.png]]', [['a.png', PNG, SIZE]]);
    const sessionId = (await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`))).body.issue.run.session.id;
    await dispatcher.close();
    await waitFor(
      async () =>
        !server.runtime.gateway.isOnline(
          issue.run.session?.deviceId ?? (await getIssue(server, issue.id)).run.session.deviceId,
        ),
    );
    const { issue: seen } = await agentIssue(server, sessionId);
    expect(seen.attachments).toEqual([
      { name: 'a.png', mime: 'image/png', size: PNG.length, path: null, error: expect.any(String) },
    ]);
  });
});


it('设计提示词在附件换路径后渲染，失败重试保留原消息、origin 和快照', async () => {
  const { server, dispatcher, project } = await setup();
  await server.api.put('/api/prompts/design', { content: 'DESIGN\n{{issueDescription}}' });
  const issue = await draft(server, project.id, '  看 ![[a.png]]  ', [['a.png', PNG, SIZE]], {
    initialKind: 'design', designSkills: false,
  });
  dispatcher.replyWith('session.start', 'result.session.start.error');
  const failed = await server.api.post(`/api/issues/${issue.id}/start`);
  const first = startPayload(dispatcher);
  expect(first.prompt).toBe(`DESIGN\n  看 [Image #1: ${pathOf(issue, 'a.png')}]  `);
  expect(first.images).toEqual([{ path: pathOf(issue, 'a.png'), mime: 'image/png' }]);
  expect((await getItems(server, failed.body.issue.run.session.id))[0].origin).toBe('design');
  await server.api.put('/api/prompts/design', { content: 'CHANGED {{issueDescription}}' });
  await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { claudeRuntimeOverride: { artifact: 'on' } });
  dispatcher.replyWith('session.start', 'result.session.start.ok');
  const retried = await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
  expect(retried.body.startError).toBeNull();
  expect(startPayload(dispatcher).prompt).toBe(first.prompt);
  expect(startPayload(dispatcher).claudeRuntime).toEqual(first.claudeRuntime);
  expect((await getItems(server, failed.body.issue.run.session.id)).filter((i: any) => i.kind === 'user_message').every((i: any) => i.origin === 'design')).toBe(true);
});

it('不用 plan mode 的规划先替换附件路径，再原样代入规划提示词', async () => {
  const { server, dispatcher, project } = await setup();
  await server.api.put('/api/prompts/planning', { content: 'PLAN\n{{issueDescription}}' });
  const issue = await draft(server, project.id, '  看 ![[design.png]]\n', [['design.png', PNG, SIZE]], { initialKind: 'planning', planMode: false });
  const response = await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
  expect(response.body.startError).toBeNull();
  const payload = startPayload(dispatcher);
  expect(payload.prompt).toBe(`PLAN\n  看 [Image #1: ${pathOf(issue, 'design.png')}]\n`);
  expect(payload.planMode).toBe(false); expect(payload.images).toHaveLength(1);
  expect((await getItems(server, response.body.issue.run.session.id))[0].origin).toBe('planning');
});
