import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import {
  attachmentUploads,
  files,
  issueActivities,
  issueAttachments,
  issueDependencies,
  issueRevisions,
  issueRunActivities,
  issueRuns,
  issues,
  kanbanPlacements,
  projects,
} from '../src/db/schema.ts';
import { stageUpload, UPLOAD_HELD_MS } from '../src/domain/issues/attachments.ts';
import { ownerUserId } from '../src/domain/queries.ts';
import { createIssue, getIssue } from './support/harness.ts';
import { bench } from './support/queue.ts';

async function setup() {
  const { server, db, project, pushes } = await bench();
  server.clock.freeze();
  const { api } = server;
  const owner = ownerUserId(db);
  const path = '/api/projects/' + project.id + '/issues';
  const draft = { title: '带附件', description: '描述', workspace: 'main' };
  const upload = (name: string, bytes: string, ownerId: string | null = owner, age = 0) => {
    const { id } = stageUpload(
      db,
      { ownerId: ownerId ?? owner, name, bytes: Buffer.from(bytes), width: null, height: null },
      new Date(server.clock.now().getTime() - age),
    );
    if (ownerId === null) db.update(attachmentUploads).set({ ownerId: null }).where(eq(attachmentUploads.id, id)).run();
    return id;
  };
  const snapshot = () => ({
    rows: [
      projects,
      issues,
      issueRevisions,
      issueRuns,
      kanbanPlacements,
      issueActivities,
      issueRunActivities,
      issueDependencies,
      files,
      issueAttachments,
      attachmentUploads,
    ].map((table) => db.select().from(table).all()),
    events: pushes.length,
  });
  const create = async (light: boolean) => {
    const attachments = [upload('a.txt', 'one')];
    if (!light) return createIssue(server, project.id, { attachments });
    const result = await api.post('/api/deck/issues', { projectId: project.id, title: draft.title, description: '', attachments });
    expect(result.status).toBe(201);
    return getIssue(server, result.body.id);
  };
  return { api, path, draft, db, project, upload, create, snapshot, pushes };
}

const invalid = { status: 409, body: { error: { code: 'attachments_invalid' } } };

it('旧创建整批拒绝他人暂存，不留编号或动态，升级前无归属仍限 24 小时且只消费一次', async () => {
  const { api, path, draft, project, upload, snapshot } = await setup();
  const legacy = upload('legacy', 'old', null);
  const own = upload('mine', 'new');
  const foreign = upload('other', 'foreign', 'usr_other');
  const expired = upload('expired', 'old', null, UPLOAD_HELD_MS + 1);
  const save = (attachments: string[]) => api.post(path, { ...draft, attachments });
  const before = snapshot();
  expect(await save([own, legacy, foreign])).toMatchObject(invalid);
  expect(await save([expired])).toMatchObject(invalid);
  expect(
    await api.post('/api/deck/issues', { projectId: project.id, title: draft.title, description: '', attachments: [legacy] }),
  ).toMatchObject(invalid);
  expect(snapshot()).toEqual(before);
  expect(await save([own, legacy])).toMatchObject({
    status: 201,
    body: { issue: { number: 1, attachments: [{ name: 'mine' }, { name: 'legacy' }] } },
  });
  expect(await save([legacy])).toMatchObject(invalid);
});

for (const light of [true, false]) {
  it(
    '旧编辑' + (light ? '轻 Issue' : '真草稿') + '先核版本，再核暂存身份，拒绝时保留原文件、暂存、设置、依赖和动态',
    async () => {
      const { api, upload, create, snapshot } = await setup();
      const issue = await create(light);
      const dep = await create(false);
      const own = upload('local', 'new');
      const legacy = upload('legacy', 'old', null);
      const save = (attachments: string[], expectedRevision = issue.revision) =>
        api.patch('/api/issues/' + issue.id, {
          expectedRevision,
          attachments,
          dependsOn: [dep.id],
          model: 'new-model',
          title: '改名',
        });
      for (const owner of ['usr_other', 'cli_other', 'ses_other']) {
        const foreign = upload('a.txt', 'other', owner);
        const before = snapshot();
        expect(await save([foreign], 'stale')).toMatchObject({
          status: 409,
          body: { error: { code: 'issue_edit_conflict' } },
        });
        expect(await save([own, legacy, foreign])).toMatchObject(invalid);
        expect(snapshot()).toEqual(before);
      }
      expect(await save([own, legacy])).toMatchObject({
        status: 200,
        body: { issue: { attachments: [{ name: 'local' }, { name: 'legacy' }] } },
      });
    },
  );
}

for (const source of ['旧页', '旧页连同执行设置', 'Deck']) {
  it(source + '同名换件只记一次附件编辑和推送，原 ID 重存不重复，抽屉与旧页共用动态 ID', async () => {
    const { api, upload, create, pushes, db } = await setup();
    const issue = await create(true);
    const deck = '/api/deck/issues/' + issue.id;
    const old = '/api/issues/' + issue.id;
    const mixed = source === '旧页连同执行设置';
    const save = (current: typeof issue, attachment: string) =>
      source === 'Deck'
        ? api.patch(deck, { expectedUpdatedAt: current.updatedAt, attachments: [attachment] })
        : api.patch(old, {
            expectedRevision: current.revision,
            attachments: [attachment],
            ...(mixed && { workspace: 'worktree' }),
          });
    pushes.length = 0;
    expect((await save(issue, upload('a.txt', 'different'))).status).toBe(200);
    const next = (await api.get(old)).body.issue;
    expect(next.attachments[0].id).not.toBe(issue.attachments[0].id);
    expect(next.attachments[0].fileId).not.toBe(issue.attachments[0].fileId);
    expect(next.attachments[0].size).toBe(9);
    expect(db.select().from(issueRuns).all()).toHaveLength(mixed ? 1 : 0);
    const activityEvents = () => pushes.filter((e) => e.type === 'issue.activity.updated');
    const changes = [
      ...(mixed ? [{ field: 'workspace', before: 'main', after: 'worktree' }] : []),
      { field: 'attachments', before: ['a.txt'], after: ['a.txt'] },
    ];
    const edits = db.select().from(issueActivities).where(eq(issueActivities.kind, 'edited')).all();
    expect(edits).toHaveLength(1);
    expect(edits[0]!.data).toEqual({ changes });
    const id = edits[0]!.id;
    expect(activityEvents()).toMatchObject([{ activity: { id, kind: 'edited', data: { changes } } }]);
    const notifications = () => pushes.map((event) => event.type).sort();
    expect(notifications()).toEqual([
      ...(source === 'Deck' ? ['deck.changed'] : []),
      'issue.activity.updated',
      'issue.updated',
    ]);
    pushes.length = 0;
    expect((await save(next, next.attachments[0].id)).status).toBe(200);
    expect(notifications()).toEqual(source === 'Deck' ? [] : ['issue.updated']);
    for (const path of [deck, old + '/activities']) {
      expect((await api.get(path)).body.activities).toMatchObject([
        { kind: 'created' },
        { id, kind: 'edited', data: { changes } },
      ]);
    }
  });
}
