import { issueRef } from '@vibench/connection/issue-ref';
import { expect, it } from '@vibench/test-kit';
import { sql } from 'drizzle-orm';
import { listByProject } from '../src/domain/issue-views/issue.ts';
import { listRefs } from '../src/domain/issue-views/refs.ts';
import { changeState } from './support/issue-state.ts';
import { bench, create } from './support/queue.ts';

async function setup() {
  const b = await bench();
  const path = '/api/projects/' + b.project.id + '/issues/refs';
  return { b, path, read: async () => (await b.server.api.get(path)).body.issues };
}

it('列出项目的全部 Issue，已关闭的也在，编号大的在前，只带引用要显示的', async () => {
  const { b, read } = await setup();
  expect(await read()).toEqual([]);
  const first = (await create(b, { title: '第一个', description: '字'.repeat(300) })).body.issue;
  const second = (await create(b, { title: '第二个', description: '  短的\n' })).body.issue;
  await changeState(b.server, first.id, 'done');

  const refs = await read();
  expect(refs).toEqual([
    { id: second.id, number: 2, title: '第二个', summary: '  短的\n', state: 'open', updatedAt: expect.any(String) },
    {
      id: first.id,
      number: 1,
      title: '第一个',
      summary: '字'.repeat(200),
      state: 'done',
      updatedAt: expect.any(String),
    },
  ]);
  // The Web makes the same of a pushed Issue.
  expect(refs).toEqual(listByProject(b.db, b.project.id).map(issueRef));
});

it('没登录、项目不存在时的回答和完整的列表一样', async () => {
  const { b, path } = await setup();
  for (const [api, url, status] of [
    [b.server.anonymous(), path, 401],
    [b.server.api, '/api/projects/prj_none/issues/refs', 404],
  ] as const) {
    const refs = await api.get(url);
    const full = await api.get(url.replace('/refs', ''));
    expect(refs.status).toBe(status);
    expect([refs.status, refs.body]).toEqual([full.status, full.body]);
  }
});

it('不查会话表', async () => {
  const { b } = await setup();
  await create(b);
  b.db.run(sql`alter table sessions rename to sessions_away`);
  expect(listRefs(b.db, b.project.id)).toHaveLength(1);
  expect(() => listByProject(b.db, b.project.id)).toThrow();
});
