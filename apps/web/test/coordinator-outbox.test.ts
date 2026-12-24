import { describe, expect, it, vi } from 'vitest';
import type { UserMessageItem } from '../src/lib/api/types.ts';
import { ApiError, OutcomeUnknownError, UnconfirmedResponseError } from '../src/lib/api/client.ts';
import type { DraftContent } from '../src/lib/coordinator-draft.ts';
import { workerDraftKey } from '../src/lib/coordinator-draft.ts';
import {
  createOutbox,
  inFlight,
  landing,
  outboxNote,
  type Outgoing,
  outgoingInput,
  type Talk,
  putBackHold,
  sendingWords,
  unsettled,
} from '../src/lib/coordinator-outbox.ts';
import type { ThreadEntry } from '../src/lib/coordinator-thread.ts';
import { userSays } from '../src/storybook/coordinator/build.ts';
import { entryOf, outboxWorld } from './support/outbox.ts';

const C = 'crd_1';
const W = workerDraftKey(C, 'builder');

const words = (text: string): DraftContent => ({ text, attachments: [] });
/** A picture uploaded, with this page's own copy of it. */
const picture = (name: string) => ({
  key: name,
  name,
  mime: 'image/png',
  size: 9,
  status: 'done' as const,
  url: `blob:${name}`,
  upload: { id: `upl_${name}`, name, mime: 'image/png', size: 9, width: 1, height: 1 },
});
const talk = (over: Partial<Talk> = {}): Talk => ({ name: 'builder', takenOver: false, after: null, ...over });
const refusal = (message = '服务器出错') => new ApiError(500, 'internal_error', message);
const cut = () => new OutcomeUnknownError('closed');
const unsent = () => new ApiError(0, 'network_error', '连不上主机');

/** What stands under each bubble now. */
function said(world: ReturnType<typeof outboxWorld>, key = C) {
  const rows = world.outbox.rows(key);
  return rows.map((row) => world.words(key, row)?.text ?? '');
}

describe('按下就在列表里', () => {
  it('0.6 秒内不写字，之后写「发送中」，超过 8 秒写网络较慢；确认后不写，读到那一条就去掉', async () => {
    const world = outboxWorld();
    const id = world.outbox.send(C, words('改一下'));
    expect(world.outbox.rows(C)).toMatchObject([{ sendId: id, text: '改一下', state: 'trying' }]);
    expect(said(world)).toEqual(['']);
    await world.advance(599);
    expect(said(world)).toEqual(['']);
    await world.advance(1);
    expect(said(world)).toEqual(['发送中']);
    await world.advance(7400);
    expect(said(world)).toEqual(['发送中']);
    await world.advance(1);
    expect(said(world)).toEqual(['网络较慢，还在发送']);
    await world.calls[0]!.ok(7);
    expect(world.outbox.rows(C)).toMatchObject([{ state: 'received', seq: 7 }]);
    expect(said(world)).toEqual(['']);
    world.outbox.settle(C, [entryOf(world.outbox.rows(C)[0]!, 7)]);
    expect(world.outbox.rows(C)).toEqual([]);
  });

  it('每种说法都说清楚下一次什么时候会变', () => {
    const row: Outgoing = { ...words('话'), sendId: 'a', at: 1000, state: 'trying', left: true };
    const at = (now: number, downSince?: number) => sendingWords(row, { head: true, downSince, now });
    expect(at(1000).changesAt).toBe(1600);
    expect(at(1600)).toMatchObject({ text: '发送中', busy: true, changesAt: 9001 });
    expect(at(9001).changesAt).toBeUndefined();
    // Away for less than two seconds is not said, as at the top of the page.
    expect(at(3000, 2000)).toMatchObject({ text: '发送中', changesAt: 4000 });
    expect(at(4000, 2000)).toMatchObject({ text: '连接断开，恢复后自动发送' });
  });

  it('连着按三次：都在列表里，一条确认了才发下一条', async () => {
    const world = outboxWorld();
    for (const text of ['一', '二', '三']) world.outbox.send(C, words(text));
    expect(world.outbox.rows(C).map((row) => row.text)).toEqual(['一', '二', '三']);
    await world.advance(600);
    expect(said(world)).toEqual(['发送中', '等上一条发出', '等上一条发出']);
    expect(world.sent()).toEqual(['一']);
    await world.calls[0]!.ok(1);
    expect(world.sent()).toEqual(['一', '二']);
    await world.calls[1]!.ok(2);
    await world.calls[2]!.ok(3);
    expect(world.sent()).toEqual(['一', '二', '三']);
  });

  it('不同的会话各发各的，互不等待', () => {
    const world = outboxWorld();
    world.outbox.send(C, words('给 Coordinator'));
    world.outbox.send(C, words('给 builder'), talk());
    world.outbox.send('crd_2', words('另一个'));
    expect(world.calls.map(({ id, row }) => [id, row.text, row.to?.name])).toEqual([
      [C, '给 Coordinator', undefined],
      [C, '给 builder', 'builder'],
      ['crd_2', '另一个', undefined],
    ]);
  });
});

describe('没收到确认就再发，编号不变', () => {
  it('间隔 1、2、4、8 秒，之后都是 8 秒', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    for (let n = 0; n < 6; n += 1) {
      await world.calls[n]!.fail(cut());
      await world.advance(8000);
    }
    expect(world.calls.slice(0, 6).map(({ waited }) => waited)).toEqual([0, 1000, 2000, 4000, 8000, 8000]);
    expect(new Set(world.calls.map(({ row }) => row.sendId)).size).toBe(1);
  });

  it('15 秒没有回答就中断，再发一次；中断的那次后来有了回答也算收到', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    await world.advance(14_999);
    expect(world.calls[0]!.signal.aborted).toBe(false);
    await world.advance(1);
    expect(world.calls[0]!.signal.aborted).toBe(true);
    await world.advance(1000);
    expect(world.calls).toHaveLength(2);
    await world.calls[0]!.ok(4);
    expect(world.outbox.rows(C)).toMatchObject([{ state: 'received', seq: 4 }]);
  });

  it('网关说主机不在（没有版本的 5xx）不是主机拒绝，照样再发', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    await world.calls[0]!.fail(new UnconfirmedResponseError(502, 'http_502', 'Bad Gateway'));
    await world.advance(1000);
    expect(world.calls).toHaveLength(2);
  });

  it('断开时不按间隔试，恢复时马上试', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    world.connect(false);
    await world.calls[0]!.fail(cut());
    await world.advance(30_000);
    expect(world.calls).toHaveLength(1);
    expect(said(world)).toEqual(['连接断开，恢复后自动发送']);
    world.connect(true);
    expect(world.calls).toHaveLength(2);
    await world.calls[1]!.ok(1);
    expect(world.outbox.rows(C)[0]!.state).toBe('received');
  });

  it('断开前发出去、一直没有回答的那次，恢复时不再等它', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    world.connect(false);
    await world.advance(3000);
    world.connect(true);
    expect(world.calls[0]!.signal.aborted).toBe(true);
    expect(world.calls).toHaveLength(2);
  });
});

describe('断开时按下', () => {
  it('先不发，可以放回；恢复后自动发', async () => {
    const world = outboxWorld();
    world.connect(false);
    await world.advance(5000);
    world.outbox.send(C, words('话'));
    await world.advance(600);
    expect(world.calls).toHaveLength(0);
    expect(world.words(C)).toMatchObject({ text: '连接断开，恢复后自动发送', back: true });
    world.connect(true);
    expect(world.sent()).toEqual(['话']);
  });

  it('直连试过一次就算可能已经送到，不能放回；经隧道确知没交出去的可以', async () => {
    for (const [tunnel, back] of [
      [false, false],
      [true, true],
    ] as const) {
      const world = outboxWorld({ tunnel });
      world.outbox.send(C, words('话'));
      world.connect(false);
      await world.calls[0]!.fail(unsent());
      await world.advance(5000);
      expect(world.words(C)).toMatchObject({ text: '连接断开，恢复后自动发送', back });
    }
  });

  it('超过 2 分钟：没发出去，恢复了也不自己发；点重试才发', async () => {
    const world = outboxWorld();
    world.connect(false);
    world.outbox.send(C, words('话'));
    await world.advance(119_999);
    expect(world.outbox.rows(C)[0]!.state).toBe('waiting');
    await world.advance(1);
    expect(world.words(C)).toMatchObject({
      text: '没发出去：断开超过 2 分钟',
      failed: true,
      retry: true,
      back: true,
    });
    world.connect(true);
    await world.advance(60_000);
    expect(world.calls).toHaveLength(0);
    world.outbox.retry(C, world.outbox.rows(C)[0]!.sendId);
    expect(world.sent()).toEqual(['话']);
    await world.advance(600);
    expect(said(world)).toEqual(['发送中']);
  });

  it('发出去过、2 分钟没收到确认：说可能已经送到，重试还是同一个编号', async () => {
    const world = outboxWorld();
    const id = world.outbox.send(C, words('话'));
    world.connect(false);
    await world.calls[0]!.fail(cut());
    await world.advance(120_000);
    expect(world.words(C)).toMatchObject({
      text: '2 分钟没收到确认，可能已经送到',
      failed: true,
      retry: true,
      back: true,
    });
    world.connect(true);
    world.outbox.retry(C, id);
    expect(world.calls.map(({ row }) => row.sendId)).toEqual([id, id]);
  });

  it('连着但一直没有回答，2 分钟也停下，正在等的那次一并中断', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    await world.advance(120_000);
    expect(world.words(C)).toMatchObject({ text: '2 分钟没收到确认，可能已经送到' });
    expect(world.calls.every(({ signal }) => signal.aborted)).toBe(true);
    const tried = world.calls.length;
    await world.advance(60_000);
    expect(world.calls).toHaveLength(tried);
  });

  it('推送通道一直不通时，点重试也马上试一次', () => {
    const world = outboxWorld();
    world.connect(false);
    world.outbox.send(C, words('话'));
    void world.advance(120_000);
    return world.advance(0).then(() => {
      world.outbox.retry(C, world.outbox.rows(C)[0]!.sendId);
      expect(world.sent()).toEqual(['话']);
    });
  });
});

describe('主机拒绝', () => {
  it('马上算没发出去，写明原因，后面的停下等它；重试后接着发', async () => {
    const world = outboxWorld();
    const first = world.outbox.send(C, words('一'));
    world.outbox.send(C, words('二'));
    await world.calls[0]!.fail(refusal());
    await world.advance(600);
    expect(said(world)).toEqual(['没发出去：服务器出错', '等上一条发出']);
    expect(world.words(C)).toMatchObject({ failed: true, retry: true, back: true });
    await world.advance(130_000);
    expect(said(world)).toEqual(['没发出去：服务器出错', '等上一条发出']);
    expect(world.calls).toHaveLength(1);
    world.outbox.retry(C, first);
    expect(world.sent()).toEqual(['一', '一']);
    // What waited behind it goes on, however long ago it was pressed: the user has just acted.
    await world.calls[1]!.ok(1);
    expect(world.sent()).toEqual(['一', '一', '二']);
  });

  it('接管状态用按下时看到的，自动重试沿用，点重试换成当时的', async () => {
    const world = outboxWorld();
    const id = world.outbox.send(C, words('话'), talk({ takenOver: true }));
    await world.calls[0]!.fail(cut());
    await world.advance(1000);
    await world.calls[1]!.fail(new ApiError(409, 'coordinator_takeover_changed', 'x'));
    expect(said(world, W)).toEqual(['没发出去：接管状态刚变了，请确认后再发']);
    world.outbox.retry(W, id, false);
    expect(world.calls.map(({ row }) => row.to!.takenOver)).toEqual([true, true, false]);
  });
});

describe('放回输入框', () => {
  const file = { key: 'k', name: '截图.png', mime: 'image/png', size: 9, status: 'done' as const };
  const reply = { seq: 3, who: 'search-cli', words: '好了' };

  it('没发出去的：文字、附件和回复的对象原样交回，后面的接着发', async () => {
    const world = outboxWorld();
    const id = world.outbox.send(C, { text: '一', attachments: [file], reply });
    world.outbox.send(C, words('二'));
    await world.calls[0]!.fail(refusal());
    expect(world.outbox.takeBack(C, id)).toEqual({ text: '一', attachments: [file], reply });
    expect(world.outbox.rows(C).map((row) => row.text)).toEqual(['二']);
    expect(world.sent()).toEqual(['一', '二']);
  });

  it('等上一条的可以放回，正在发的不行', () => {
    const world = outboxWorld();
    const first = world.outbox.send(C, words('一'));
    const second = world.outbox.send(C, words('二'));
    expect(world.outbox.takeBack(C, first)).toBeNull();
    expect(world.outbox.takeBack(C, second)).toEqual(words('二'));
    expect(world.outbox.rows(C).map((row) => row.text)).toEqual(['一']);
  });

  it('放回会超过 20 个附件就先不放，写明原因；Coordinator 已结束就没有这个按钮', () => {
    const many = (count: number) => Array.from({ length: count }, (_, n) => ({ ...file, key: `k${n}` }));
    expect(putBackHold({ attachments: many(5) }, { attachments: many(15) })).toBeUndefined();
    expect(putBackHold({ attachments: many(5) }, { attachments: many(16) })).toBe('附件超过 20 个，先删掉几个再放回');
    const row: Outgoing = { ...words('话'), sendId: 'a', at: 0, state: 'failed', left: false, why: '没发出去：x' };
    const at = { head: true, downSince: undefined, now: 5000 };
    expect(sendingWords(row, at)).toMatchObject({ retry: true, back: true });
    expect(sendingWords(row, { ...at, ended: true })).toMatchObject({ retry: true, back: false });
  });
});

describe('推送先到', () => {
  it('还没有回答就在 Thread 里读到：算收到，接着发下一条，迟到的回答不再算一次', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('一'));
    world.outbox.send(C, words('二'));
    world.outbox.settle(C, [entryOf(world.outbox.rows(C)[0]!, 5)]);
    expect(world.outbox.rows(C).map((row) => row.text)).toEqual(['二']);
    expect(world.sent()).toEqual(['一', '二']);
    await world.calls[0]!.ok(5);
    expect(world.received).toEqual([[C, '一', 5]]);
  });

  it('对 Worker 说的也只算收到一次，不论先知道的是回答还是推送', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('一'), talk());
    const entry = entryOf(world.outbox.rows(W)[0]!, 5);
    world.outbox.settle(C, [entry]);
    await world.calls[0]!.ok(5);
    world.outbox.settle(C, [entry]);
    expect(world.received).toEqual([[W, '一', 5]]);
  });

  it('一样的两句话靠编号分开', () => {
    const world = outboxWorld();
    world.outbox.send(C, words('继续'));
    world.outbox.send(C, words('继续'));
    const [, second] = world.outbox.rows(C);
    expect(unsettled(world.outbox.rows(C), [entryOf(world.outbox.rows(C)[0]!, 5)])).toEqual([second]);
  });

  it('读到的末尾从它后面开始（它在没加载的那一段里）：去掉；末尾那一段还没读到它：留着', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('一'));
    await world.calls[0]!.ok(5);
    // The receipt of what was said after it can be in the Thread first.
    const other = userSays(9, '2026-12-23T00:00:00.000Z', '后一句');
    expect(unsettled(world.outbox.rows(C), [other])).toHaveLength(1);
    expect(unsettled(world.outbox.rows(C), [other], 5)).toHaveLength(1);
    expect(unsettled(world.outbox.rows(C), [other], 6)).toEqual([]);
    world.outbox.settle(C, [other], 5);
    expect(world.outbox.rows(C)).toHaveLength(1);
    world.outbox.settle(C, [other], 6);
    expect(world.outbox.rows(C)).toEqual([]);
  });

  it('刚去掉的那条在 Thread 里填实一次，别的不', async () => {
    const world = outboxWorld();
    const id = world.outbox.send(C, words('一'));
    expect(world.outbox.filling('别的')).toBeUndefined();
    await world.advance(3000);
    expect(world.outbox.filling(id)).toBe(0);
    await world.calls[0]!.ok(5);
    await world.advance(50);
    world.outbox.settle(C, [entryOf(world.outbox.rows(C)[0]!, 5)]);
    // 气泡换了地方再画一次（排着 → 回合里），接着填，不从头来。
    expect(world.outbox.filling(id)).toBe(50);
    await world.advance(150);
    expect(world.outbox.filling(id)).toBeUndefined();
  });

  it('自己的预览图多留一会，主机的图读到之前接着用；到时候放掉一次', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
    const world = outboxWorld();
    const id = world.outbox.send(C, { text: '看图', attachments: [picture('a.png')] });
    expect(world.outbox.picture(id, 'a.png')).toBe('blob:a.png');
    await world.calls[0]!.ok(5);
    world.outbox.settle(C, [entryOf(world.outbox.rows(C)[0]!, 5)]);
    expect(world.outbox.picture(id, 'a.png')).toBe('blob:a.png');
    expect(world.outbox.picture(id, 'b.png')).toBeUndefined();
    await world.advance(30_000);
    expect(world.outbox.picture(id, 'a.png')).toBeUndefined();
    world.outbox.clear();
    expect(revoke.mock.calls).toEqual([['blob:a.png']]);
    revoke.mockRestore();
  });

  it('离开清单后马上清空（退出登录）：预览图也只放掉一次', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
    const world = outboxWorld();
    world.outbox.send(C, { text: '看图', attachments: [picture('a.png')] });
    await world.calls[0]!.ok(5);
    world.outbox.settle(C, [entryOf(world.outbox.rows(C)[0]!, 5)]);
    world.outbox.clear();
    await world.advance(30_000);
    expect(revoke.mock.calls).toEqual([['blob:a.png']]);
    revoke.mockRestore();
  });

  it('发给 Server 的：编号、上传、回复的对象；对 Worker 说的带上按下时的接管状态', () => {
    const world = outboxWorld();
    const reply = { seq: 7, who: null, words: '好了' };
    world.outbox.send(C, { text: '看图', attachments: [picture('a.png')], reply });
    const row = world.outbox.rows(C)[0]!;
    expect(outgoingInput(row)).toEqual({
      attachments: ['upl_a.png'],
      target: { sendId: row.sendId, refs: [{ to: 'E:7' }] },
    });
    world.outbox.send(C, words('停'), { name: 'b', takenOver: true, after: null });
    world.outbox.send(C, words('起来'), { name: 'c', takenOver: false, reactivate: true, after: null });
    const target = (name: string) => outgoingInput(world.outbox.rows(workerDraftKey(C, name))[0]!).target;
    expect(target('b')).toEqual({ sendId: expect.any(String), to: 'b', via: 'session', takenOver: true });
    expect(target('c')).toMatchObject({ to: 'c', via: 'session', takenOver: false, reactivate: true });
  });
});

describe('对 Worker 说的话留到时间线上出现', () => {
  const S = 'as_1';
  const item = (id: number, text: string, over: Partial<UserMessageItem> = {}) =>
    ({ id, sessionId: S, seq: id, kind: 'user_message', text, delivery: 'delivered', createdAt: '', ...over }) as never;
  const row = (sendId: string, text: string, over: Partial<Outgoing> = {}): Outgoing => ({
    ...words(text),
    sendId,
    at: 0,
    state: 'received',
    left: true,
    seq: 1,
    to: talk({ after: { session: S, item: 10 } }),
    ...over,
  });
  const at = (items: never[], hasOlder = false) => ({ sessionId: S, items, hasOlder });
  const held = (sendId: string, held: string | null): ThreadEntry => {
    const entry = entryOf(row(sendId, 'x'), 1);
    return { ...entry, placement: { ...entry.placement, held } } as ThreadEntry;
  };

  it('按下之后出现的同样文字才是它；一样的两句各对各的', () => {
    const rows = [row('a', '继续'), row('b', '继续')];
    expect(landing(rows, at([item(9, '继续')]), []).landed).toEqual([]);
    expect(landing(rows, at([item(9, '继续'), item(11, '继续')]), []).landed).toEqual(['a']);
    expect(landing(rows, at([item(11, '继续'), item(12, '继续')]), []).landed).toEqual(['a', 'b']);
  });

  it('不把别人发给它的当成它；带附件的字会变，认按下后的第一条', () => {
    expect(landing([row('a', '看')], at([item(11, '看', { origin: 'coordinator_worker' })]), []).landed).toEqual([]);
    const file = { key: 'k', name: 'a.png', mime: 'image/png', size: 1, status: 'done' as const };
    const rows = [row('a', '看 ![[a.png]]', { attachments: [file] })];
    expect(landing(rows, at([item(11, '看 /Users/x/a.png')]), []).landed).toEqual(['a']);
  });

  it('重新启用时可能并进开场的说明里', () => {
    const rows = [row('a', '接着做')];
    const brief = item(1, '# 你是 builder\n接着做', { origin: 'coordinator_brief', sessionId: 'as_2' });
    expect(landing(rows, { sessionId: 'as_2', items: [brief], hasOlder: false }, []).landed).toEqual(['a']);
  });

  it('时间线上迟早要画、现在由底部的「还没进会话」画着：先不画气泡；没送出的不再等', () => {
    const rows = [row('a', '话')];
    expect(landing(rows, at([]), [held('a', 'worker')])).toMatchObject({ landed: [], hidden: ['a'] });
    expect(landing(rows, at([]), [held('a', null)])).toMatchObject({ landed: [], hidden: [] });
    expect(landing(rows, at([]), [held('a', 'dropped')])).toMatchObject({ landed: ['a'], hidden: [] });
  });

  it('读到的时间线已经接不上按下的时候：不再等；还没读到就先留着', () => {
    const rows = [row('a', '话')];
    expect(landing(rows, at([item(30, '后来的')], true), []).landed).toEqual(['a']);
    expect(landing(rows, at([item(10, '之前的'), item(30, '后来的')], true), []).landed).toEqual([]);
    expect(landing(rows, { sessionId: S, items: null }, []).landed).toEqual([]);
  });

  it('在 Thread 里读到了就算收到', () => {
    const rows = [row('a', '话', { state: 'trying', left: true })];
    expect(landing(rows, at([item(11, '话')]), [held('a', null)]).landed).toEqual(['a']);
  });

  it('时间线比回执先到：不再画气泡，但留在列表里等回执；没发过的、没发出去的、带附件的不猜', () => {
    const timeline = at([item(11, '话')]);
    const trying = row('a', '话', { state: 'trying', left: true });
    expect(landing([trying], timeline, [])).toMatchObject({ landed: [], hidden: ['a'] });
    expect(landing([{ ...trying, state: 'waiting' }], timeline, [])).toMatchObject({ landed: [], hidden: ['a'] });
    expect(landing([trying], at([item(9, '话'), item(11, '别的')]), [])).toMatchObject({ landed: [], hidden: [] });
    const file = { key: 'k', name: 'a.png', mime: 'image/png', size: 1, status: 'done' as const };
    for (const over of [
      { state: 'waiting' as const, left: false },
      { state: 'failed' as const },
      { attachments: [file] },
    ])
      expect(landing([{ ...trying, ...over }], timeline, [])).toMatchObject({ landed: [], hidden: [] });
  });

  it('连发两句一样的：第一句让位以后，它在时间线上的那一条不会再当成第二句', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('继续'), talk({ after: { session: S, item: 10 } }));
    world.outbox.send(C, words('继续'), talk({ after: { session: S, item: 10 } }));
    await world.calls[0]!.ok(3);
    const first = landing(world.outbox.rows(W), at([item(11, '继续')]), []);
    expect(first.landed).toEqual([world.outbox.rows(W)[0]!.sendId]);
    world.outbox.drop(W, first.landed, first.passed);
    const [second] = world.outbox.rows(W);
    expect(landing([second!], at([item(11, '继续')]), [])).toMatchObject({ landed: [], hidden: [] });
    await world.calls[1]!.ok(4);
    expect(landing(world.outbox.rows(W), at([item(11, '继续')]), []).landed).toEqual([]);
    expect(landing(world.outbox.rows(W), at([item(11, '继续'), item(12, '继续')]), []).landed).toEqual([second!.sendId]);
  });

  it('在途时不能交回：正在发或会自动发的算，没发出去的不算', async () => {
    const world = outboxWorld();
    expect(inFlight(world.outbox.rows(W))).toBe(false);
    world.outbox.send(C, words('话'), talk());
    expect(inFlight(world.outbox.rows(W))).toBe(true);
    await world.calls[0]!.fail(refusal());
    expect(inFlight(world.outbox.rows(W))).toBe(false);
    world.outbox.retry(W, world.outbox.rows(W)[0]!.sendId, false);
    await world.calls[1]!.ok(3);
    expect(inFlight(world.outbox.rows(W))).toBe(false);
    expect(world.outbox.rows(W)).toHaveLength(1);
    world.outbox.settle(C, [entryOf(world.outbox.rows(W)[0]!, 3)]);
    expect(world.outbox.rows(W)).toHaveLength(1);
    world.outbox.drop(W, [world.outbox.rows(W)[0]!.sendId]);
    expect(world.outbox.rows(W)).toEqual([]);
  });
});

describe('不在眼前时输入框上方的一句', () => {
  const row = (over: Partial<Outgoing>): Outgoing => ({
    ...words('话'),
    sendId: 'a',
    at: 0,
    state: 'trying',
    left: true,
    ...over,
  });
  it('0.6 秒内不写，之后写几条在发；有没发出去的先说它', () => {
    expect(outboxNote([], 0)).toBeNull();
    expect(outboxNote([row({ state: 'received' })], 5000)).toBeNull();
    expect(outboxNote([row({})], 599)).toEqual({ sendId: row({}).sendId, changesAt: 600 });
    expect(outboxNote([row({}), row({ sendId: 'b', state: 'waiting' })], 600)).toMatchObject({
      text: '2 条消息发送中',
      sendId: 'a',
    });
    expect(outboxNote([row({ state: 'failed' }), row({ sendId: 'b', state: 'waiting' })], 600)).toMatchObject({
      text: '有消息没发出去',
      failed: true,
      sendId: 'a',
    });
  });
});

describe('刷新页面', () => {
  const upload = { id: 'upl_1', name: '截图.png', mime: 'image/png', size: 9, width: 4, height: 3 };
  const file = {
    key: 'k',
    name: '截图.png',
    mime: 'image/png',
    size: 9,
    status: 'done' as const,
    url: 'blob:x',
    upload,
  };

  it('2 分钟内的接着发，编号、附件和回复的对象都在；可能已经送到的也说得出', async () => {
    const world = outboxWorld();
    const id = world.outbox.send(C, {
      text: '看 ![[截图.png]]',
      attachments: [file as never],
      reply: { seq: 3, who: null, words: '好了' },
    });
    world.outbox.send(C, words('二'), talk({ takenOver: true, after: { session: 'as_1', item: 4 } }));
    const after = await world.reload(30_000);
    expect(after.calls.map(({ row }) => row)).toMatchObject([
      {
        sendId: id,
        text: '看 ![[截图.png]]',
        attachments: [{ name: '截图.png', status: 'done', upload }],
        reply: { seq: 3 },
      },
      { text: '二', to: { name: 'builder', takenOver: true, after: { session: 'as_1', item: 4 } } },
    ]);
    // Only the uploaded file is kept, not this page's copy of it.
    expect(after.outbox.rows(C)[0]!.attachments[0]!.url).toBeUndefined();
    after.connect(false);
    await after.calls[0]!.fail(unsent());
    await after.advance(120_000);
    expect(said(after)).toEqual(['2 分钟没收到确认，可能已经送到']);
  });

  it('正在发的时候刷新，过了 2 分钟才回来：说可能已经送到', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    expect(said(await world.reload(121_000))).toEqual(['2 分钟没收到确认，可能已经送到']);
  });

  it('更早的显示为没发出去，不自己发', async () => {
    const world = outboxWorld();
    world.connect(false);
    world.outbox.send(C, words('旧话'));
    const after = await world.reload(121_000);
    expect(after.calls).toHaveLength(0);
    expect(said(after)).toEqual(['没发出去：断开超过 2 分钟']);
  });

  it('被拒绝的原因也还在', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    await world.calls[0]!.fail(refusal());
    const after = await world.reload(1000);
    expect(said(after)).toEqual(['没发出去：服务器出错']);
    expect(after.calls).toHaveLength(0);
  });

  it('退出登录后什么都不留；换了主机不读上一台的', async () => {
    const world = outboxWorld();
    world.outbox.send(C, words('话'));
    expect((await world.reload(0, 'host:b')).outbox.rows(C)).toEqual([]);
    const again = outboxWorld();
    again.outbox.send(C, words('话'));
    again.outbox.clear();
    expect(again.calls[0]!.signal.aborted).toBe(true);
    expect(again.outbox.rows(C)).toEqual([]);
    expect([...again.storage.items.values()]).toEqual([]);
    await again.calls[0]!.ok(1);
    expect(again.received).toEqual([]);
    expect((await again.reload(0)).outbox.rows(C)).toEqual([]);
  });

  it('存不下、存的东西读不懂都不影响发送', async () => {
    const world = outboxWorld();
    world.storage.full = true;
    world.outbox.send(C, words('话'));
    expect(world.sent()).toEqual(['话']);
    const broken = outboxWorld();
    for (const text of ['{', '[]', '{"host":"local","rows":{"crd_1":[{"text":1},null,{"sendId":"a"}]}}']) {
      broken.storage.items.set('vibench.coordinator-outbox', text);
      const after = await broken.reload(0);
      expect(after.outbox.rows(C)).toEqual([]);
    }
  });
});

it('列表没变时交回同一个数组', () => {
  const { outbox } = outboxWorld();
  outbox.send(C, words('话'));
  expect(outbox.rows(C)).toBe(outbox.rows(C));
  expect(outbox.rows('crd_none')).toBe(outbox.rows('crd_other'));
});

it('createOutbox 没有存储也能用', () => {
  const world = outboxWorld();
  const outbox = createOutbox({ ...world.options, storage: () => undefined });
  outbox.start('local');
  outbox.send(C, words('话'));
  expect(outbox.rows(C)).toHaveLength(1);
});
