import { expect, test } from 'bun:test';
import type { WorkbenchList } from '@vibench/http';
import { renderOverview } from '../src/render.ts';

// `vibench overview`: each project's started, unended issues, under the Workbench's names for who
// moves next (轮到你, 工作中, and the shelved ones of 暂缓); drafts and ended issues are not listed.

type Fields = {
  number: number;
  status?: string;
  attention?: { reason: string };
  shelf?: { reason: string };
  session?: { busy: boolean; waitingForUser: string | null };
};
function card(fields: Fields, projectId = 'prj_a') {
  const {
    number,
    status = 'running',
    attention = null,
    shelf = null,
    session = { busy: false, waitingForUser: null },
  } = fields;
  const run = { status, attention, shelf, session };
  return { issue: { projectId, number, title: `Issue ${number}`, run }, glance: {} };
}
function overview(cards: ReturnType<typeof card>[]): string {
  const projects = [
    { id: 'prj_a', name: 'alpha' },
    { id: 'prj_b', name: 'beta' },
  ];
  return renderOverview({ projects, cards } as unknown as WorkbenchList);
}

test('轮到你、工作中、已搁置各有标签，草稿和已结束的不列', () => {
  const text = overview([
    card({ number: 1, attention: { reason: 'question' } }),
    card({ number: 2, shelf: { reason: 'plan' } }),
    card({ number: 3 }),
    card({ number: 4, status: 'waiting' }),
    card({ number: 5, status: 'draft' }),
    card({ number: 6, status: 'done' }),
  ]);
  expect(text).toContain('[轮到你 · question] #1 [running] Issue 1');
  expect(text).toContain('[暂缓 · 已搁置 plan] #2 [running] Issue 2');
  expect(text).toContain('[工作中] #3 [running] Issue 3');
  expect(text).toContain('[工作中] #4 [waiting] Issue 4');
  expect(text).not.toContain('#5');
  expect(text).not.toContain('#6');
  expect(text).not.toMatch(/待关注|进行中/);
});

test('搁置之后 Agent 自己又在工作是工作中；提问还挂着仍是已搁置', () => {
  const text = overview([
    card({ number: 1, shelf: { reason: 'plan' }, session: { busy: true, waitingForUser: null } }),
    card({ number: 2, shelf: { reason: 'question' }, session: { busy: true, waitingForUser: 'question' } }),
  ]);
  expect(text).toContain('[工作中] #1');
  expect(text).toContain('[暂缓 · 已搁置 question] #2');
});

test('项目里没有可列的 Issue：说没有轮到你、工作中或已搁置的', () => {
  const text = overview([card({ number: 1, status: 'draft' })]);
  expect(text).toBe(
    'alpha (prj_a)\n  没有轮到你、工作中或已搁置的 Issue。\n\nbeta (prj_b)\n  没有轮到你、工作中或已搁置的 Issue。\n',
  );
});
