import { expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { deckExample } from '../../../packages/http/test/fixtures/deck.ts';
import { paths } from '../src/app/paths.ts';
import { deckColumns, deckEntry, deckScope, projectCells, seenKey, visit, watchUnread } from '../src/lib/deck-shell.ts';

const { projects } = deckExample();
const row = projects.rows[0]!;
const mark = row.watermark;
const now = projects.asOf;

it('新版首页在手机显示列表，桌面保留新建入口，项目不进旧版', () => {
  expect(paths.coordinators()).toBe('/');
  expect(paths.newCoordinator()).toBe('/?new=1');
  expect(paths.deck('a/b')).toBe('/projects/a%2Fb');
  expect(paths.projectSettings('a/b')).toBe('/projects/a%2Fb/settings');
  expect(deckEntry(true, '')).toBe('coordinators');
  expect(deckEntry(false, '?new=1')).toBe('coordinators');
  expect(deckEntry(false, '')).toBe('deck');
});

it('项目统计确认目标和设备，目录单独失败、旧空目录或缺行均保留当前项目', () => {
  const project = { ...row, deviceId: 'device-from-scope' };
  for (const rows of [undefined, [], [{ ...row, id: 'other' }], [row]]) {
    expect(deckScope(rows, row.id, { directoryReady: false, project })).toEqual({ state: 'ready', project });
  }
  expect(deckScope([], row.id, { directoryReady: true, project })).toEqual({ state: 'ready', project });
});

it('统计 404 覆盖旧缓存，其他项目和全部页都不能沿用该范围确认', () => {
  expect(deckScope([row], row.id, { directoryReady: true, project: row, notFound: true })).toEqual({
    state: 'missing',
  });
  expect(deckScope([], 'other', { directoryReady: false, project: row })).toEqual({ state: 'unknown' });
  expect(deckScope([], null, { directoryReady: false, project: row })).toEqual({ state: 'unknown' });
  expect(deckScope([row], null, { directoryReady: true, project: row })).toEqual({ state: 'ready' });
});

it('目录未到不当空，没有项目与无效深链分开，空项目仍可工作', () => {
  const ready = { directoryReady: true };
  expect(deckScope(undefined, null, { directoryReady: false }).state).toBe('unknown');
  expect(deckScope(undefined, 'unknown', { directoryReady: false }).state).toBe('unknown');
  expect(deckScope([], null, ready).state).toBe('empty');
  expect(deckScope([], row.id, ready).state).toBe('missing');
  expect(deckScope([row], 'other', ready).state).toBe('missing');
  expect(deckScope([row], row.id, ready)).toEqual({ state: 'ready', project: row });
  expect(deckScope([row], null, ready).state).toBe('ready');
});

it('两道分隔线各占 1px，先收统计再收项目，左栏随时能收起', () => {
  expect(deckColumns(1298, false)).toEqual({ left: 300, right: 300 });
  expect(deckColumns(1297, false)).toEqual({ left: 300, right: 34 });
  expect(deckColumns(1032, false)).toEqual({ left: 300, right: 34 });
  expect(deckColumns(1031, false)).toEqual({ left: 34, right: 34 });
  expect(deckColumns(1440, true)).toEqual({ left: 34, right: 300 });
  fc.assert(
    fc.property(fc.integer({ min: 768, max: 2560 }), fc.boolean(), (width, folded) => {
      const { left, right } = deckColumns(width, folded);
      expect(width - left - right - 2).toBeGreaterThanOrEqual(696);
      if (folded) expect(left).toBe(34);
    }),
    { seed: 121302 },
  );
});

it('格子沿用服务端顺序，默认前五，选中后面的项目会展开', () => {
  const rows = Array.from({ length: 7 }, (_, index) => ({ ...row, id: String(7 - index) }));
  expect(projectCells(rows, null, false)).toEqual(rows.slice(0, 5));
  expect(projectCells(rows, '1', false)).toEqual(rows);
  expect(projectCells(rows, null, true)).toEqual(rows);
});

it('首次以响应为基准，全部页不代读。跨窗口查看消点，迟到的旧响应不能倒退水位', () => {
  const first = visit(undefined, now, mark, false);
  expect(first.unread).toBe(false);
  const next = { ...mark, commentPosition: 4 };
  const other = visit(first.saved, now, next, false);
  expect(other).toEqual({ unread: true, saved: first.saved });
  const read = visit(other.saved, '2026-12-13T04:00:00.001Z', next, true);
  expect(read.unread).toBe(false);
  expect(visit(read.saved, now, mark, true)).toEqual(read);
  expect(visit(read.saved, now, mark, false)).toEqual(read);
  expect(seenKey('one', 'ab')).not.toBe(seenKey('onea', 'b'));
  expect(seenKey('one', 'ab')).not.toBe(seenKey('two', 'ab'));
});

it('同一 asOf 下第二个窗口迟到的评论不能回写旧位置，第三条仍然亮点', () => {
  const comment = (commentPosition: number) => ({ ...mark, commentPosition });
  const first = visit(undefined, now, comment(2), true);
  const late = visit(first.saved, now, comment(1), true);
  expect(late).toEqual(first);
  expect(visit(late.saved, now, comment(2), false)).toEqual(first);
  expect(visit(late.saved, now, comment(3), false).unread).toBe(true);
});

it('相同时间和五项水位下的另一条 Issue 编辑仍亮点，精确比较累计值且不倒退', () => {
  const edit = (total: bigint) => ({ ...mark, activityTotal: total.toString() });
  function check(total: bigint) {
    const before = visit(undefined, now, edit(total), true);
    expect(visit(before.saved, now, edit(total + 1n), false)).toEqual({ ...before, unread: true });
    const read = visit(before.saved, now, edit(total + 1n), true);
    expect(visit(read.saved, now, edit(total), true)).toEqual(read);
    expect(visit(read.saved, now, edit(total), false)).toEqual(read);
    expect(visit(read.saved, now, edit(total + 1n), false)).toEqual(read);
  }
  check(9n);
  check(9007199254740992n);
  fc.assert(fc.property(fc.bigInt({ min: 0n, max: 10n ** 25n }), check), { seed: 121318 });
});

it('旧五项记录缺少累计值，以首次新响应重新建立基线', () => {
  const legacy = now + '|' + JSON.stringify([now, 1, null, null, null]);
  expect(visit(legacy, now, mark, false)).toEqual(visit(undefined, now, mark, false));
});

it('两个可见窗口共用记录，迟到的选中页不回写，storage 消点并在下次活动重新点亮', () => {
  const records = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
  };
  const key = seenKey('user', row.id);
  const open = (position: number, scope: string | null) => {
    const window = Object.assign(new EventTarget(), { localStorage });
    const document = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
    const changes: boolean[] = [];
    const watermark = { ...mark, activityTotal: String(position), commentPosition: position };
    const close = watchUnread({
      window,
      document,
      identity: 'user',
      scope,
      fresh: true,
      data: { ...projects, rows: [{ ...row, watermark }] },
      onChange: (dots) => changes.push(dots.has(row.id)),
    });
    const refresh = () => window.dispatchEvent(Object.assign(new Event('storage'), { key }));
    return { close, refresh, changes };
  };
  const current = open(2, row.id);
  const saved = records.get(key);
  expect(saved).toBeDefined();
  const late = open(1, row.id);
  expect(records.get(key)).toBe(saved);
  late.close();
  const all = open(3, null);
  expect(all.changes).toEqual([true]);
  current.close();
  const reader = open(3, row.id);
  all.refresh();
  expect(all.changes).toEqual([true, false]);
  reader.close();
  all.close();
  all.refresh();
  expect(all.changes).toHaveLength(2);
  const next = open(4, null);
  expect(next.changes).toEqual([true]);
  next.close();
});

it('同毫秒的连续 Thread 条目和纯评论分别点亮，不依赖本机时间或字段顺序', () => {
  const first = visit(undefined, now, mark, true);
  const reordered = { entryKey: mark.entryKey, ...Object.fromEntries(Object.entries(mark).reverse()) };
  expect(visit(first.saved, now, { ...reordered, ...mark }, false).unread).toBe(false);
  fc.assert(
    fc.property(fc.string(), fc.nat(), (suffix, position) => {
      const changed = { ...mark, entryKey: mark.entryKey + '|' + suffix };
      expect(visit(first.saved, now, changed, false).unread).toBe(true);
      const second = visit(first.saved, now, changed, true);
      expect(visit(second.saved, now, { ...changed, commentPosition: 4 + position }, false).unread).toBe(true);
    }),
    { seed: 121315 },
  );
});
