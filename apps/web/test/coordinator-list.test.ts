import { expect, it } from 'vitest';
import {
  COORDINATOR_LIST_KEY,
  focusToken,
  keepListOpen,
  leftTarget,
  listLink,
  type ListPlace,
  readListOpen,
  withoutLeftTarget,
} from '../src/lib/coordinator-list.ts';
import { deckOrigin } from '../src/lib/deck-work.ts';

const pageWith = (held: Record<string, string> = {}) => ({
  held,
  localStorage: {
    getItem: (key: string) => held[key] ?? null,
    setItem: (key: string, value: string) => void (held[key] = value),
  },
});
const blocked = {
  get localStorage(): Storage {
    throw new DOMException('denied', 'SecurityError');
  },
};
const search = (text: string) => new URLSearchParams(text);

it('开关记在这个浏览器里，存的值坏了或存储不可用都当关着', () => {
  const page = pageWith();
  expect(readListOpen(page)).toBe(false);
  keepListOpen(page, true);
  expect(readListOpen(page)).toBe(true);
  expect(readListOpen(pageWith(page.held))).toBe(true);
  keepListOpen(page, false);
  expect(readListOpen(page)).toBe(false);
  for (const bad of ['', '{', '1', 'null', '"true"'])
    expect(readListOpen(pageWith({ [COORDINATOR_LIST_KEY]: bad }))).toBe(false);
  expect(readListOpen(blocked)).toBe(false);
  expect(() => keepListOpen(blocked, true)).not.toThrow();
});

it('只有 Flag 和 Task 要在左栏定位，去掉它们时别的参数都留着', () => {
  expect(leftTarget(search('flag=2'))).toBe('flag 2');
  expect(leftTarget(search('worker=a&task=3'))).toBe('task 3');
  for (const other of ['', 'question=2', 'focus=router', 'reply=4', 'flag=', 'flag=x', 'task=0', 'worker=a'])
    expect(leftTarget(search(other))).toBeNull();
  const before = search('worker=a&task=3&flag=1&issue=9');
  expect(withoutLeftTarget(before).toString()).toBe('worker=a&issue=9');
  expect(before.get('task')).toBe('3');
});

const place = (parts: Partial<ListPlace> = {}): ListPlace => ({
  id: 'a',
  search: search(''),
  state: null,
  key: 'k1',
  projectId: 'p-a',
  ...parts,
});

it('连着换几个 Coordinator，来处一直是最初的那个', () => {
  for (const [state, origin] of [
    [{ deck: { projectId: null } }, null],
    [{ deck: { projectId: 'source' } }, 'source'],
    [null, 'p-a'],
  ] as const) {
    const first = listLink('b', undefined, place({ state }));
    expect(first).toMatchObject({ to: '/coordinators/b', replace: false });
    const second = listLink('c', undefined, place({ id: 'b', projectId: 'p-b', state: first.state, key: 'k2' }));
    expect(deckOrigin(second.state, 'p-c')).toBe(origin);
  }
});

it('还不知道当前在哪个项目时不编一个来处，下一页用自己的项目', () => {
  const { state } = listLink('b', undefined, place({ projectId: undefined }));
  expect(deckOrigin(state, 'p-b')).toBe('p-b');
});

it('点别的 Coordinator 的事换过去并定位', () => {
  const from = place({ search: search('worker=x&question=1') });
  expect(listLink('b/1', { kind: 'question', n: 2 }, from).to).toBe('/coordinators/b%2F1?question=2');
  expect(listLink('b', { kind: 'router' }, from).to).toBe('/coordinators/b?focus=router');
});

it('点当前这个自己的事只换定位，打开着的 Worker 留着，不多一条历史记录', () => {
  const from = place({ search: search('worker=x&workerSession=2&task=3&question=1') });
  expect(listLink('a', { kind: 'flag', n: 2 }, from)).toMatchObject({
    to: '/coordinators/a?worker=x&workerSession=2&flag=2',
    replace: true,
  });
  expect(listLink('a', { kind: 'router' }, from).to).toBe('/coordinators/a?worker=x&workerSession=2&focus=router');
});

it('再点一次同一件事，定位的记号也不同；别处来的没有记号', () => {
  const ask = (key: string, state: unknown) =>
    listLink('a', { kind: 'question', n: 2 }, place({ key, state, search: search('question=2') }));
  const once = ask('k1', null);
  const again = ask('k2', once.state);
  expect(again.to).toBe(once.to);
  expect(focusToken(again.state)).not.toBe(focusToken(once.state));
  for (const state of [null, {}, { deck: { projectId: null } }, { focus: 3 }])
    expect(focusToken(state)).toBeUndefined();
});
