import { describe, expect, it, vi } from 'vitest';
import { ScrollQueue, notchesPerPage, scrollSender, swipeStep, wheelLines, wheelQueueCap } from '../src/features/herdr/terminal/paging.ts';
import { wheelText } from '../src/features/herdr/terminal/keys.ts';

function harness(cap = 10) {
  const requests: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const send = vi.fn(() => new Promise<void>((resolve, reject) => requests.push({ resolve, reject })));
  const onChange = vi.fn();
  return { queue: new ScrollQueue({ cap, send, onChange }), send, onChange, requests };
}
const settled = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('翻页手势与换算', () => {
  it.each([[5, -30, 1], [0, 30, -1], [0, -20, 0], [40, -30, 0], [0, -24, 1], [24, 24, 0]])('位移 %s/%s → %s', (x, y, step) => {
    expect(swipeStep(x, y)).toBe(step);
  });
  it.each([[24, 3, 4], [20, 3, 3], [1, 3, 1], [30, 1, 15]])('半页 %s 行 / %s → %s 格', (rows, lines, count) => {
    expect(notchesPerPage(rows, lines)).toBe(count);
  });
  it.each(['claude', 'codex'])('发送策略 %s：页和格一次写入，失败向上传递', async kind => {
    expect(wheelLines(kind)).toBe(1);
    const onScroll = vi.fn().mockResolvedValue(undefined);
    const cell = { column: 2, row: 3 };
    const send = scrollSender(kind);
    await send({ unit: 'pages', amount: -2, rows: 24, cell, onScroll });
    expect(onScroll).toHaveBeenLastCalledWith(kind === 'claude' ? '\x1b[5~'.repeat(2) : wheelText(-2 * notchesPerPage(24, wheelLines(kind)), cell));
    await send({ unit: 'notches', amount: 3, rows: 24, cell, onScroll });
    expect(onScroll).toHaveBeenLastCalledWith(wheelText(3, cell));
    onScroll.mockRejectedValueOnce(new Error('offline'));
    await expect(send({ unit: 'pages', amount: 1, rows: 24, cell, onScroll })).rejects.toThrow('offline');
  });
  it.each(['agy', 'other', 'constructor', undefined])(
    '发送策略 %s：一批滚动保留方向、步数和零起始坐标',
    async (kind) => {
      const onScroll = vi.fn().mockResolvedValue(undefined);
      const cell = { column: 0, row: 3 };
      const send = scrollSender(kind);
      await send({ unit: 'pages', amount: -2, rows: 25, cell, onScroll });
      await send({ unit: 'notches', amount: 3, rows: 25, cell, onScroll });
      expect(onScroll.mock.calls).toEqual([
        [{ direction: 'up', steps: 24, ...cell }],
        [{ direction: 'down', steps: 3, ...cell }],
      ]);
      onScroll.mockRejectedValueOnce(new Error('offline'));
      await expect(send({ unit: 'pages', amount: 1, rows: 25, cell, onScroll })).rejects.toThrow('offline');
    },
  );
});

describe('Claude 按键翻页与桌面封顶', () => {
  it.each([1, -1, 4, -2, 10, -10])('Claude %s 页一次写入，不依赖行数或坐标', async amount => {
    const onScroll = vi.fn().mockResolvedValue(undefined);
    await scrollSender('claude')({ unit: 'pages', amount, rows: 40, cell: { column: 7, row: 9 }, onScroll });
    expect(onScroll).toHaveBeenCalledExactlyOnceWith((amount > 0 ? '\x1b[6~' : '\x1b[5~').repeat(Math.abs(amount)));
  });
  it.each(['claude', 'codex', 'other', 'constructor', undefined])('桌面 %s 正负累计封顶', async kind => {
    const cap = kind === 'claude' ? 8 : 40;
    expect(wheelQueueCap(kind)).toBe(cap);
    const h = harness(wheelQueueCap(kind));
    h.queue.add(1); h.queue.add(80);
    h.requests[0]!.resolve(); await settled();
    expect(h.send).toHaveBeenLastCalledWith(cap);
    h.queue.add(-80);
    h.requests[1]!.resolve(); await settled();
    expect(h.send).toHaveBeenLastCalledWith(-cap);
  });
});

describe('滚动合并队列', () => {
  it('空闲立即发送；连滑五次先一页再四页，提示净值五页', async () => {
    const h = harness();
    h.queue.add(1);
    expect(h.send).toHaveBeenCalledExactlyOnceWith(1);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: true, net: 1 });
    for (let i = 0; i < 4; i++) h.queue.add(1);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: true, net: 5 });
    h.requests[0]!.resolve(); await settled();
    expect(h.send.mock.calls).toEqual([[1], [4]]);
    h.requests[1]!.resolve(); await settled();
    expect(h.onChange).toHaveBeenLastCalledWith({ active: false, net: 5 });
    h.queue.add(-1);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: true, net: -1 });
  });
  it('待发方向相抵，净值包含已发部分', async () => {
    const h = harness();
    for (const n of [1, 1, 1, -1]) h.queue.add(n);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: true, net: 2 });
    h.requests[0]!.resolve(); await settled();
    expect(h.send.mock.calls).toEqual([[1], [1]]);
  });
  it.each([10, 40])('正负待发封顶 %s，超出部分丢弃', async cap => {
    const h = harness(cap);
    h.queue.add(1);
    for (let i = 0; i < cap + 5; i++) h.queue.add(1);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: true, net: cap + 1 });
    h.requests[0]!.resolve(); await settled();
    expect(h.send).toHaveBeenLastCalledWith(cap);
    h.queue.add(-cap - 5);
    h.requests[1]!.resolve(); await settled();
    expect(h.send).toHaveBeenLastCalledWith(-cap);
  });
  it('待发抵消后不发送；零输入不启动队列', async () => {
    const h = harness();
    h.queue.add(0); expect(h.send).not.toHaveBeenCalled();
    for (const n of [1, 1, -1]) h.queue.add(n);
    h.requests[0]!.resolve(); await settled();
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: false, net: 1 });
  });
  it('已发与待发相抵为零仍通知零提示', () => {
    const h = harness();
    h.queue.add(1); h.queue.add(-1);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: true, net: 0 });
  });
  it('失败丢弃待发，不重试，下一次能重新发送', async () => {
    const h = harness();
    h.queue.add(1); h.queue.add(4);
    h.requests[0]!.reject(new Error('offline')); await settled();
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.onChange).toHaveBeenLastCalledWith({ active: false, net: undefined });
    h.queue.add(-2);
    expect(h.send).toHaveBeenLastCalledWith(-2);
  });
  it.each(['resolve', 'reject'] as const)('clear 后旧请求 %s 不影响新队列', async finish => {
    const h = harness();
    h.queue.add(1); h.queue.add(4); h.queue.clear();
    expect(h.onChange).toHaveBeenLastCalledWith({ active: false, net: undefined });
    h.queue.add(-1); h.queue.add(-2);
    if (finish === 'resolve') h.requests[0]!.resolve();
    else h.requests[0]!.reject(new Error('old'));
    await settled();
    expect(h.send.mock.calls).toEqual([[1], [-1]]);
    h.requests[1]!.resolve(); await settled();
    expect(h.send.mock.calls).toEqual([[1], [-1], [-2]]);
  });
});
