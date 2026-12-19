import { crdCoordinators, crdEntries } from '@vibench/coordinator';
import type { DeckIssueWriteResponse } from '@vibench/http';
import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { createDeckIssue, updateDeckIssue } from '../src/domain/deck/issue-writes.ts';
import { deckProjects } from '../src/domain/deck/reads.ts';
import { recordComment } from '../src/domain/issues/comments.ts';
import { at, seedCoordinator } from './support/deck-link.ts';
import { createProject, getIssue } from './support/harness.ts';
import { bench } from './support/queue.ts';

it('RB1 冻结时钟连续改两条 Issue，按 ID 逆序、更新时间持平或低于项目最大值均推进水位', async () => {
  const { server, project } = await bench();
  const { api, clock } = server;
  clock.freeze();
  const snapshot = async () => {
    const res = await api.get('/api/deck/projects');
    expect(res.status).toBe(200);
    expect(res.body.asOf).toBe(clock.now().toISOString());
    return res.body.rows[0];
  };
  const create = async (title: string): Promise<DeckIssueWriteResponse> => {
    const res = await api.post('/api/deck/issues', { projectId: project.id, title, description: '' });
    expect(res.status).toBe(201);
    return res.body;
  };
  const edit = async (issue: DeckIssueWriteResponse, title: string): Promise<DeckIssueWriteResponse> => {
    const res = await api.patch('/api/deck/issues/' + issue.id, { expectedUpdatedAt: issue.updatedAt, title });
    expect(res.status).toBe(200);
    return res.body;
  };
  const one = await create('甲');
  const first = await snapshot();
  const two = await create('乙');
  const second = await snapshot();
  const [a, b] = one.id > two.id ? [one, two] : [two, one];
  const a1 = await edit(a, '改甲');
  const afterA = await snapshot();
  const b1 = await edit(b, '改乙');
  const afterB = await snapshot();
  expect(a1.updatedAt).toBe(b1.updatedAt);
  expect(afterB.lastActivityAt).toBe(afterA.lastActivityAt);
  expect(afterB.watermark).not.toEqual(afterA.watermark);
  expect(second.lastActivityAt).toBe(first.lastActivityAt);
  expect(second.watermark).not.toEqual(first.watermark);

  const a2 = await edit(a1, '再改甲');
  const a3 = await edit(a2, '第三次改甲');
  const before = await snapshot();
  const b2 = await edit(b1, '再改乙');
  expect(b2.updatedAt < a3.updatedAt).toBe(true);
  const after = await snapshot();
  expect(after.watermark.issueUpdatedAt).toBe(a3.updatedAt);
  expect(after.lastActivityAt).toBe(a3.updatedAt);
  expect(BigInt(after.watermark.activityTotal)).toBe(BigInt(before.watermark.activityTotal) + 1n);
  await edit(b2, '再改乙');
  expect(await snapshot()).toEqual(after);

  const old = await getIssue(server, b.id);
  const settings = await api.patch('/api/issues/' + b.id, {
    expectedRevision: old.revision,
    autoReview: !old.run.autoReview,
  });
  expect(settings.status).toBe(200);
  expect(settings.body.issue.revision).not.toBe(old.revision);
  expect(await snapshot()).toEqual(after);
});

it('同毫秒空建 Coordinator、追加 Thread、评论分别推进，已有条目入批和改名不推进', async () => {
  const { db, project } = await bench();
  const now = new Date(at);
  const read = () => deckProjects(db, now).rows[0]!;
  expect(read().watermark).toMatchObject({ activityTotal: '0' });
  for (const id of ['z', 'a']) {
    seedCoordinator(db, project.id, id);
    expect(read()).toMatchObject({ lastActivityAt: at, watermark: { activityTotal: id === 'z' ? '1' : '2' } });
  }
  for (const seq of [1, 2]) {
    db.insert(crdEntries)
      .values({
        coordinatorId: 'a',
        seq,
        at,
        kind: 'user.message',
        links: [],
        from: 'user',
        content: { text: '同一时刻' },
      })
      .run();
    expect(read().watermark).toMatchObject({ activityTotal: String(2 + seq) });
  }
  const previous = read();
  db.update(crdEntries).set({ inBatch: 1 }).run();
  db.update(crdCoordinators).set({ title: '新标题' }).where(eq(crdCoordinators.id, 'a')).run();
  expect(read()).toEqual(previous);
  const { issue } = createDeckIssue(db, { projectId: project.id, title: '测试', description: '' }, 'user', now);
  recordComment(db, issue.id, { author: { type: 'user' }, text: '原文' }, at);
  const { watermark } = read();
  expect(watermark).toMatchObject({
    activityTotal: String(BigInt(+now) + 1n + 4n + BigInt(watermark.commentPosition!)),
  });
});

it('固定种子逐项目对照 BigInt 累加，超过安全整数以后仍保留较早 Issue 的 1ms 编辑，排序用实际时间', async () => {
  const { db, project, server } = await bench();
  const other = await createProject(server, '/projects/second');
  let seed = 20261213;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  // Far-future dates exercise >2^53 with a small fixture; UTC milliseconds cross second boundaries.
  const base = Date.parse('8100-01-01T00:00:00.999Z');
  const now = new Date(base);
  const totals = new Map<string, bigint>();
  const latest = new Map<string, string>();
  const create = (projectId: string, date: Date) => {
    const { issue } = createDeckIssue(db, { projectId, title: '测试', description: '' }, 'user', date);
    totals.set(projectId, (totals.get(projectId) ?? 0n) + BigInt(+date) + 1n);
    if (issue.updatedAt > (latest.get(projectId) ?? '')) latest.set(projectId, issue.updatedAt);
    return issue;
  };
  const first = create(project.id, now);
  for (let i = 0; i < 60; i++) create(project.id, new Date(base + next()));
  create(other.id, new Date(base + 2 ** 33));
  expect(totals.get(project.id)!).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
  const check = () => {
    const { rows } = deckProjects(db, now);
    expect(rows.map((r) => r.id)).toEqual([other.id, project.id]);
    for (const row of rows) {
      expect(row.lastActivityAt).toBe(latest.get(row.id)!);
      expect(row.watermark).toMatchObject({ activityTotal: totals.get(row.id)!.toString() });
    }
  };
  check();
  updateDeckIssue(db, first.id, { title: '编辑', expectedUpdatedAt: first.updatedAt }, 'user', now);
  totals.set(project.id, totals.get(project.id)! + 1n);
  check();
});
