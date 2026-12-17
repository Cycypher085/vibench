import { startedBy } from './support/engine.ts';
import { ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_ISSUE } from '@vibench/connection/attachments';
import { describe, expect, it } from '@vibench/test-kit';
import { attachmentUploads, files, issueAttachments, issueItems, issueItemVersions } from '../src/db/schema.ts';
import { STAGED_MAX_BYTES, STAGED_MAX_COUNT, UPLOAD_HELD_MS } from '../src/domain/issues/attachments.ts';
import { API_ATTACHMENTS } from '../src/http/api-contract.ts';
import { BODY_LIMITS } from '../src/http/body.ts';
import { createIssue, createProject, startTestServer, type TestServer } from './support/harness.ts';

// Issue attachments (kb/plans/2026-11-04-issue-attachments.md): files are uploaded on their own,
// held for a day, and become the issue's when it is saved with their ids. Only a draft changes them.

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  const project = await createProject(server);
  return { server, dispatcher, project };
}

async function upload(
  server: TestServer,
  name: string | null,
  bytes: Buffer,
  options: { type?: string; width?: number; height?: number } = {},
) {
  const query = new URLSearchParams();
  if (name !== null) query.set('name', name);
  if (options.width !== undefined) query.set('width', String(options.width));
  if (options.height !== undefined) query.set('height', String(options.height));
  const response = await fetch(`${server.url}/api/attachments?${query}`, {
    method: 'POST',
    headers: { ...server.api.headers(), 'content-type': options.type ?? 'application/octet-stream' },
    body: bytes,
  });
  return { status: response.status, body: (await response.json()) as any };
}

async function uploaded(
  server: TestServer,
  name: string,
  bytes: Buffer,
  options: { type?: string; width?: number; height?: number } = {},
) {
  const response = await upload(server, name, bytes, options);
  expect(response.status).toBe(201);
  return response.body.upload;
}

async function fileOf(server: TestServer, issueId: string, fileId: string) {
  const response = await fetch(`${server.url}/api/issues/${issueId}/files/${fileId}`, {
    headers: server.api.headers(),
  });
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    bytes: Buffer.from(await response.arrayBuffer()),
  };
}

describe('上传附件', () => {
  it('原始字节上传，得到 upl_ 和规整后的名字、类型、大小、宽高', async () => {
    const { server } = await setup();
    const response = await upload(server, 'design login.png', PNG, { type: 'image/png', width: 1280, height: 800 });
    expect(response).toEqual({
      status: 201,
      body: {
        upload: {
          id: expect.stringMatching(/^upl_/),
          name: 'design login.png',
          mime: 'image/png',
          size: PNG.length,
          width: 1280,
          height: 800,
        },
      },
    });
  });

  it('图片按文件头认，不信扩展名和上传时说的类型', async () => {
    const { server } = await setup();
    expect((await uploaded(server, 'photo.jpg', PNG, { type: 'image/jpeg' })).mime).toBe('image/png');
    expect((await uploaded(server, 'x.png', JPEG)).mime).toBe('image/jpeg');
    expect((await uploaded(server, 'x', GIF)).mime).toBe('image/gif');
    expect((await uploaded(server, 'x.bin', WEBP)).mime).toBe('image/webp');
  });

  it('文件头不是图片的 .png 不当图片；其他文件按扩展名，认不出的是 application/octet-stream；非图片没有宽高', async () => {
    const { server } = await setup();
    expect(await uploaded(server, 'fake.png', Buffer.from('not an image'), { width: 10, height: 10 })).toMatchObject({
      mime: 'application/octet-stream',
      width: null,
      height: null,
    });
    expect(
      await uploaded(server, 'server.log', Buffer.from('boom'), { type: 'text/plain', width: 3, height: 4 }),
    ).toMatchObject({
      mime: 'text/plain',
      width: null,
      height: null,
    });
    expect((await uploaded(server, 'IMG_0001.HEIC', Buffer.from('heic'), { type: 'image/heic' })).mime).toBe(
      'application/octet-stream',
    );
    expect((await uploaded(server, 'spec.PDF', Buffer.from('%PDF-1.7'))).mime).toBe('application/pdf');
  });

  it('图片量不出宽高时为 null', async () => {
    const { server } = await setup();
    expect(await uploaded(server, 'a.png', PNG)).toMatchObject({ width: null, height: null });
  });

  it('文件名按附件的名字规则规整，空文件也能上传', async () => {
    const { server } = await setup();
    expect((await uploaded(server, 'a/b[1].png', PNG)).name).toBe('a-b-1-.png');
    expect(await uploaded(server, '  ', Buffer.alloc(0))).toMatchObject({ name: 'file', size: 0 });
  });

  it('没有名字、宽高不是正整数时 400 invalid_attachment', async () => {
    const { server } = await setup();
    expect((await upload(server, null, PNG)).body.error.code).toBe('invalid_attachment');
    for (const width of [0, -1, 1.5])
      expect((await upload(server, 'a.png', PNG, { width, height: 1 })).status).toBe(400);
  });

  it(`单个文件的上限 ${ATTACHMENT_MAX_BYTES} 字节就是已登录请求体的上限，超了 413`, async () => {
    const { server } = await setup();
    expect(ATTACHMENT_MAX_BYTES).toBeLessThanOrEqual(BODY_LIMITS.authenticated);
    const response = await upload(server, 'big.bin', Buffer.alloc(ATTACHMENT_MAX_BYTES + 1));
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('request_too_large');
    expect((await upload(server, 'max.bin', Buffer.alloc(ATTACHMENT_MAX_BYTES))).status).toBe(201);
  });

  it('接口契约里写的上限与实际的一致', () => {
    expect(API_ATTACHMENTS).toMatchObject({
      maxBytes: ATTACHMENT_MAX_BYTES,
      perIssue: ATTACHMENTS_PER_ISSUE,
      heldMs: UPLOAD_HELD_MS,
      stagedPerCaller: { count: STAGED_MAX_COUNT, bytes: STAGED_MAX_BYTES },
    });
  });

  it('没登录不能上传', async () => {
    const { server } = await setup();
    const response = await fetch(`${server.url}/api/attachments?name=a.png`, {
      method: 'POST',
      headers: { ...server.anonymous().headers(), 'content-type': 'image/png' },
      body: PNG,
    });
    expect(response.status).toBe(401);
  });

  it('超过 24 小时的暂存在下一次上传时删掉', async () => {
    const { server } = await setup();
    const old = await uploaded(server, 'old.png', PNG);
    server.clock.advance(DAY + 1000);
    await uploaded(server, 'new.png', PNG);
    const left = server.runtime.db
      .select({ id: attachmentUploads.id })
      .from(attachmentUploads)
      .all()
      .map((row) => row.id);
    expect(left).not.toContain(old.id);
    expect(left).toHaveLength(1);
  });
});

describe('保存时绑定', () => {
  it('新建 Issue 带上 upl_：成为 Issue 的附件，按列表的顺序；暂存随即删掉', async () => {
    const { server, project } = await setup();
    const image = await uploaded(server, 'image.png', PNG, { width: 2, height: 1 });
    const log = await uploaded(server, 'server.log', Buffer.from('boom\n'));
    const issue = await createIssue(server, project.id, {
      description: '看 ![[image.png]] 和 ![[server.log]]',
      attachments: [image.id, log.id],
    });
    expect(issue.attachments).toEqual([
      {
        id: expect.stringMatching(/^ii_/),
        fileId: expect.stringMatching(/^fil_/),
        name: 'image.png',
        mime: 'image/png',
        size: PNG.length,
        width: 2,
        height: 1,
        createdAt: issue.createdAt,
      },
      {
        id: expect.stringMatching(/^ii_/),
        fileId: expect.stringMatching(/^fil_/),
        name: 'server.log',
        mime: 'text/plain',
        size: 5,
        width: null,
        height: null,
        createdAt: issue.createdAt,
      },
    ]);
    expect(server.runtime.db.select().from(attachmentUploads).all()).toEqual([]);
    expect(
      (
        await server.api.post(`/api/projects/${project.id}/issues`, {
          title: 't',
          description: '',
          workspace: 'main',
          attachments: [image.id],
        })
      ).body.error.code,
    ).toBe('attachments_invalid');
  });

  it('附件保留原来的 ID、文件信息和字节，只在 Issue 的 attachments 中列出', async () => {
    const { server, project } = await setup();
    const image = await uploaded(server, 'image.png', PNG, { width: 2, height: 1 });
    const issue = await createIssue(server, project.id, { attachments: [image.id] });
    const [attachment] = issue.attachments;
    const items = (await server.api.get(`/api/issues/${issue.id}/items`)).body.items;
    expect(items).toEqual([]);
    const stored = server.runtime.db.select().from(issueAttachments).get()!;
    expect(attachment).toMatchObject({
      id: stored.id,
      name: 'image.png',
      mime: 'image/png',
      size: PNG.length,
      width: 2,
      height: 1,
    });
    expect(await fileOf(server, issue.id, attachment.fileId)).toEqual({ status: 200, type: 'image/png', bytes: PNG });
  });

  it('Issue 的读接口、列表和推送都带着附件', async () => {
    const { server, project } = await setup();
    const image = await uploaded(server, 'image.png', PNG);
    const issue = await createIssue(server, project.id, { attachments: [image.id] });
    expect((await server.api.get(`/api/issues/${issue.id}`)).body.issue.attachments).toEqual(issue.attachments);
    expect((await server.api.get(`/api/projects/${project.id}/issues`)).body.issues[0].attachments).toEqual(
      issue.attachments,
    );
    expect((await server.api.get('/api/workbench')).body.items?.[0]?.issue?.attachments ?? issue.attachments).toEqual(
      issue.attachments,
    );
  });

  it('没有附件的 Issue 是空数组', async () => {
    const { server, project } = await setup();
    expect((await createIssue(server, project.id)).attachments).toEqual([]);
  });

  it('修改草稿时不给 attachments 就不变', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id, {
      attachments: [(await uploaded(server, 'image.png', PNG)).id],
    });
    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { title: '改个标题' });
    expect(response.body.issue.attachments).toEqual(issue.attachments);
  });

  it('列表外的附件连同文件一起删掉，留下的不变，新加的排在后面', async () => {
    const { server, project } = await setup();
    const [a, b] = [await uploaded(server, 'a.png', PNG), await uploaded(server, 'b.log', Buffer.from('b'))];
    const issue = await createIssue(server, project.id, { attachments: [a.id, b.id] });
    const [keptA, droppedB] = issue.attachments;
    server.clock.advance(1000);
    const c = await uploaded(server, 'c.txt', Buffer.from('c'));
    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [keptA.id, c.id] });
    expect(response.status).toBe(200);
    expect(response.body.issue.attachments.map((x: any) => x.name)).toEqual(['a.png', 'c.txt']);
    expect(response.body.issue.attachments[0]).toEqual(keptA);
    const db = server.runtime.db;
    expect(
      db
        .select()
        .from(issueAttachments)
        .all()
        .map((row) => row.name)
        .sort(),
    ).toEqual(['a.png', 'c.txt']);
    expect(db.select().from(issueAttachments).all()).toHaveLength(2);
    expect(db.select().from(issueItems).all()).toEqual([]);
    expect(db.select().from(issueItemVersions).all()).toEqual([]);
    expect(db.select().from(files).all()).toHaveLength(2);
    expect((await fileOf(server, issue.id, droppedB.fileId)).status).toBe(404);

    expect((await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [] })).body.issue.attachments).toEqual([]);
    expect(db.select().from(issueAttachments).all()).toEqual([]);
  });

  it('删掉附件不留没人指向的文件，别的 Issue 的附件文件还在', async () => {
    const { server, project } = await setup();
    const other = await createIssue(server, project.id, { attachments: [(await uploaded(server, 'other.png', PNG)).id] });
    const issue = await createIssue(server, project.id, {
      attachments: [(await uploaded(server, 'a.png', PNG)).id, (await uploaded(server, 'b.log', Buffer.from('b'))).id],
    });
    const db = server.runtime.db;
    const stored = () =>
      db
        .select({ issueId: files.issueId, name: files.name })
        .from(files)
        .all()
        .sort((x, y) => x.name.localeCompare(y.name));
    const unreferenced = () =>
      db.$client
        .prepare('SELECT id FROM files WHERE id NOT IN (SELECT fileId FROM issue_item_versions WHERE fileId IS NOT NULL) AND id NOT IN (SELECT fileId FROM issue_attachments)')
        .all();
    expect(stored()).toHaveLength(3);
    expect((await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [issue.attachments[0].id] })).status).toBe(200);
    expect(unreferenced()).toEqual([]);
    expect(stored()).toEqual([
      { issueId: issue.id, name: 'a.png' },
      { issueId: other.id, name: 'other.png' },
    ]);
    expect((await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [] })).status).toBe(200);
    expect(unreferenced()).toEqual([]);
    expect(stored()).toEqual([{ issueId: other.id, name: 'other.png' }]);
    expect(await fileOf(server, other.id, other.attachments[0].fileId)).toEqual({ status: 200, type: 'image/png', bytes: PNG });
  });

  it('删掉的附件名可以再用：新传一个同名文件是新的附件', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id, {
      attachments: [(await uploaded(server, 'image.png', PNG)).id],
    });
    const again = await uploaded(server, 'image.png', JPEG);
    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [again.id] });
    expect(response.body.issue.attachments).toEqual([
      expect.objectContaining({ name: 'image.png', mime: 'image/jpeg' }),
    ]);
    expect(response.body.issue.attachments[0].id).not.toBe(issue.attachments[0].id);
  });

  it.each([
    ['不存在的 upl_', async (_server: TestServer) => ['upl_missing']],
    ['不是附件 id 的东西', async (_server: TestServer) => ['iss_x']],
    [
      '重名',
      async (server: TestServer) => [
        (await uploaded(server, 'a.png', PNG)).id,
        (await uploaded(server, 'a.png', PNG)).id,
      ],
    ],
    [
      '同一个 id 两次',
      async (server: TestServer) => {
        const id = (await uploaded(server, 'a.png', PNG)).id;
        return [id, id];
      },
    ],
    [
      `超过 ${ATTACHMENTS_PER_ISSUE} 个`,
      async (server: TestServer) =>
        Promise.all(
          Array.from({ length: ATTACHMENTS_PER_ISSUE + 1 }, (_, i) =>
            uploaded(server, `f${i}.txt`, Buffer.from('x')).then((u) => u.id),
          ),
        ),
    ],
  ])('%s：409 attachments_invalid，什么都不存', async (_label, ids) => {
    const { server, project } = await setup();
    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: 't',
      description: '',
      workspace: 'main',
      attachments: await ids(server),
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('attachments_invalid');
    expect((await server.api.get(`/api/projects/${project.id}/issues`)).body.issues).toEqual([]);
  });

  it(`正好 ${ATTACHMENTS_PER_ISSUE} 个可以`, async () => {
    const { server, project } = await setup();
    const ids = await Promise.all(
      Array.from({ length: ATTACHMENTS_PER_ISSUE }, (_, i) =>
        uploaded(server, `f${i}.txt`, Buffer.from('x')).then((u) => u.id),
      ),
    );
    expect((await createIssue(server, project.id, { attachments: ids })).attachments).toHaveLength(
      ATTACHMENTS_PER_ISSUE,
    );
  });

  it('过期的暂存不能绑定', async () => {
    const { server, project } = await setup();
    const image = await uploaded(server, 'image.png', PNG);
    server.clock.advance(DAY + 1000);
    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: 't',
      description: '',
      workspace: 'main',
      attachments: [image.id],
    });
    expect(response.body.error.code).toBe('attachments_invalid');
  });

  it('别的 Issue 的附件不能拿来用', async () => {
    const { server, project } = await setup();
    const other = await createIssue(server, project.id, {
      attachments: [(await uploaded(server, 'image.png', PNG)).id],
    });
    const issue = await createIssue(server, project.id);
    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [other.attachments[0].id] });
    expect(response.body.error.code).toBe('attachments_invalid');
    expect((await server.api.get(`/api/issues/${other.id}`)).body.issue.attachments).toEqual(other.attachments);
  });

  it('附件的增删记成 edited 活动，名字从旧到新', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id, {
      attachments: [(await uploaded(server, 'a.png', PNG)).id],
    });
    await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, {
      attachments: [issue.attachments[0].id, (await uploaded(server, 'b.log', Buffer.from('b'))).id],
    });
    await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [issue.attachments[0].id], title: issue.title });
    const edits = (await server.api.get(`/api/issues/${issue.id}/activities`)).body.activities
      .filter((a: any) => a.kind === 'edited')
      .map((a: any) => a.data.changes);
    expect(edits).toEqual([
      [{ field: 'attachments', before: ['a.png'], after: ['a.png', 'b.log'] }],
      [{ field: 'attachments', before: ['a.png', 'b.log'], after: ['a.png'] }],
    ]);
  });

  it('列表没变时不记活动', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id, {
      attachments: [(await uploaded(server, 'a.png', PNG)).id],
    });
    await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [issue.attachments[0].id] });
    const kinds = (await server.api.get(`/api/issues/${issue.id}/activities`)).body.activities.map((a: any) => a.kind);
    expect(kinds).not.toContain('edited');
  });

  it('已启动的 Issue 带 attachments 修改：409 issue_not_editable，附件只读', async () => {
    const { server, project } = await setup();
    const issue = await startedBy(server, createIssue(server, project.id, {
      description: '做事',
      start: true,
      attachments: [(await uploaded(server, 'a.png', PNG)).id],
    }));
    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { attachments: [] });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('issue_not_editable');
    expect((await server.api.get(`/api/issues/${issue.id}`)).body.issue.attachments).toHaveLength(1);
  });
});
