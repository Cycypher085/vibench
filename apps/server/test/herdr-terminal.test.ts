import { afterEach, beforeEach, expect, it, vi } from '@vibench/test-kit';
import type { HerdrTerminalEvent } from '@vibench/http';
import { TerminalHub, type TerminalIdentity } from '../src/domain/herdr-terminals.ts';
const identity = { loginHash: 'login-a', source: 'local' as const };
const other = { loginHash: 'login-b', source: 'tunnel' as const };
const original = { cols: 120, rows: 40 };
function setup(size: typeof original | null = original) {
  let present = true, online = true;
  const directory = { agent: () => present && online ? { paneId: 'p' } : undefined, size: () => size ?? undefined, view: () => ({ online, status: { state: 'connected', serverStale: true } }) };
  const gateway = { isOnline: () => online, sendCommand: vi.fn<(device: string, name: string, payload: any, timeout?: number) => Promise<any>>(async () => ({ ok: true, payload: {} })) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const hub = new TerminalHub(directory as never, gateway as never, logger);
  const events: HerdrTerminalEvent[] = [];
  const join = (requested = original, who: TerminalIdentity = identity) => hub.join(who, 'd', 'p', requested, e => events.push(e));
  const opens = () => gateway.sendCommand.mock.calls.filter(c => c[1] === 'herdr.terminal.open');
  const stream = () => opens().at(-1)![2].streamId as string;
  const frame = (seq = 1, full = true, bytes = 'YWJj') => hub.frame('d', { kind: 'herdr.terminal.frame', streamId: stream(), seq, full, width: 120, height: 40, encoding: 'ansi', bytes });
  return { hub, gateway, logger, events, join, stream, opens, frame, absent: () => { present = false; }, offline: () => { online = false; }, online: () => { online = true; } };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
it('共用 control，快照尺寸上限，第二页回放，两页原样输入和独立 CR', async () => {
  const s = setup(); const a = s.join({ cols: 200, rows: 100 }); await vi.advanceTimersByTimeAsync(0);
  expect(s.opens()[0]![2]).toMatchObject({ cols: 120, rows: 40, takeover: false });
  s.frame(); s.frame(2, false); const b = s.join({ cols: 62, rows: 20 }, other);
  expect(b.replay.map(f => f.seq)).toEqual([1, 2]); expect(s.opens()).toHaveLength(1);
  await s.hub.input(identity, a.viewerId, { text: ' 中文\n原文 ', submit: true });
  await s.hub.input(other, b.viewerId, { text: '\x1b[<64;2;2M' });
  expect(s.gateway.sendCommand).toHaveBeenCalledWith('d', 'herdr.terminal.write', { streamId: s.stream(), inputs: [{ type: 'input', text: ' 中文\n原文 ' }, { type: 'input', text: '\r' }] }, 5000);
  expect(s.gateway.sendCommand).toHaveBeenCalledWith('d', 'herdr.terminal.write', { streamId: s.stream(), inputs: [{ type: 'resize', cols: 62, rows: 20 }] }, 5000);
  expect(s.hub.watched('d', 'p')).toBe(true); s.hub.close();
});
it('尺寸各自取最小，窄 pane 不加宽；缺少原尺寸明确 failed 且不开 control', async () => {
  const s = setup({ cols: 45, rows: 30 }); const a = s.join({ cols: 80, rows: 20 }); await vi.advanceTimersByTimeAsync(0);
  expect(s.opens()[0]![2]).toMatchObject({ cols: 45, rows: 20 }); s.join({ cols: 62, rows: 50 });
  await s.hub.size(identity, a.viewerId, { cols: 70, rows: 25 });
  expect(s.gateway.sendCommand).toHaveBeenLastCalledWith('d', 'herdr.terminal.write', expect.objectContaining({ inputs: [{ type: 'resize', cols: 45, rows: 25 }] }), 5000); s.hub.close();
  const unknown = setup(null); expect(unknown.join().terminal).toMatchObject({ state: 'failed', size: null }); expect(unknown.gateway.sendCommand).not.toHaveBeenCalled(); unknown.hub.close();
});
it('DELETE 立即释放；SSE 断线 60 秒宽限，重连共用流且过期旧 viewer 不释放新页面', async () => {
  const s = setup(); const a = s.join(); await vi.advanceTimersByTimeAsync(0);
  s.hub.leave(identity, a.viewerId, { immediate: false }); expect(s.hub.watched('d', 'p')).toBe(false);
  await vi.advanceTimersByTimeAsync(59000); expect(s.gateway.sendCommand.mock.calls.filter(c => c[1] === 'herdr.terminal.close')).toHaveLength(0);
  const b = s.join(); await vi.advanceTimersByTimeAsync(1000); await s.hub.input(identity, b.viewerId, { text: 'x' });
  s.hub.leave(identity, b.viewerId, { immediate: true }); expect(s.gateway.sendCommand).toHaveBeenLastCalledWith('d', 'herdr.terminal.close', { streamId: s.stream() });
  const c = s.join(); await vi.advanceTimersByTimeAsync(0); s.hub.leave(identity, c.viewerId, { immediate: false }); await vi.advanceTimersByTimeAsync(60000);
  expect(s.gateway.sendCommand.mock.calls.filter(c => c[1] === 'herdr.terminal.close')).toHaveLength(2); s.hub.close();
});
it('输入重置 10 分钟空闲，空闲释放后 409，重新接管换 streamId', async () => {
  const s = setup(); const a = s.join(); await vi.advanceTimersByTimeAsync(0); await vi.advanceTimersByTimeAsync(500000);
  await s.hub.input(identity, a.viewerId, { text: 'x' }); await vi.advanceTimersByTimeAsync(599999); expect(s.hub.watched('d', 'p')).toBe(true);
  await vi.advanceTimersByTimeAsync(1); expect(s.events.at(-1)).toMatchObject({ terminal: { state: 'released' } });
  await expect(s.hub.input(identity, a.viewerId, { text: 'x' })).rejects.toMatchObject({ status: 409 }); const old = s.stream();
  await s.hub.takeover(identity, a.viewerId); expect(s.stream()).not.toBe(old); expect(s.opens().at(-1)![2].takeover).toBe(true); s.hub.close();
});
it('设备断线 offline/503，ready + 新快照自动重开；Agent 消失退出并拒绝输入 410', async () => {
  const s = setup(); const a = s.join(); await vi.advanceTimersByTimeAsync(0); s.offline(); s.hub.disconnect('d');
  expect(s.events.at(-1)).toMatchObject({ terminal: { state: 'offline' } }); await expect(s.hub.input(identity, a.viewerId, { text: 'x' })).rejects.toMatchObject({ status: 503 });
  s.online(); s.hub.ready('d'); s.hub.syncDevice('d'); await vi.advanceTimersByTimeAsync(0); expect(s.opens()).toHaveLength(2);
  s.absent(); s.hub.syncDevice('d'); expect(s.events.at(-1)).toMatchObject({ terminal: { state: 'exited' } });
  await expect(s.hub.input(identity, a.viewerId, { text: 'x' })).rejects.toMatchObject({ status: 410 }); expect(() => s.join()).toThrow(expect.objectContaining({ status: 410 })); s.hub.close();
});
it('跨设备和旧流迟到消息忽略；taken_over、detached、未知 reason 状态与 detail', async () => {
  const s = setup(); const a = s.join(); await vi.advanceTimersByTimeAsync(0); const old = s.stream();
  s.hub.closed('other', { kind: 'herdr.terminal.closed', streamId: old, reason: 'exited' }); expect(s.hub.watched('d', 'p')).toBe(true);
  s.hub.closed('d', { kind: 'herdr.terminal.closed', streamId: old, reason: 'terminal attach taken over' }); expect(s.events.at(-1)).toMatchObject({ terminal: { state: 'taken_over' } });
  await s.hub.takeover(identity, a.viewerId); s.hub.closed('d', { kind: 'herdr.terminal.closed', streamId: old, reason: 'exited' }); expect(s.hub.watched('d', 'p')).toBe(true);
  s.hub.closed('d', { kind: 'herdr.terminal.closed', streamId: s.stream(), reason: 'future raw reason' }); expect(s.events.at(-1)).toMatchObject({ terminal: { state: 'failed', detail: 'future raw reason' } });
  await s.hub.takeover(identity, a.viewerId); s.hub.closed('d', { kind: 'herdr.terminal.closed', streamId: s.stream(), reason: 'detached' }); expect(s.events.at(-1)).toMatchObject({ terminal: { state: 'released' } }); s.hub.close();
});
it('序列化缓存超 512 KiB 发同尺寸 resize，full 到达前增量不回放', async () => {
  const s = setup(); s.join(); await vi.advanceTimersByTimeAsync(0); s.frame(); s.frame(2, false, 'A'.repeat(520 * 1024)); s.frame(3, false);
  expect(s.gateway.sendCommand).toHaveBeenLastCalledWith('d', 'herdr.terminal.write', expect.objectContaining({ inputs: [{ type: 'resize', ...original }] }), 5000); expect(s.join().replay).toEqual([]);
  s.frame(4); s.frame(5, false); expect(s.join().replay.map(f => f.seq)).toEqual([4, 5]); s.hub.close();
});
it('viewer 绑定登录；mouse 原样透传，write 5 秒超时不重发', async () => {
  const s = setup(); const a = s.join(); await vi.advanceTimersByTimeAsync(0);
  await expect(s.hub.input(other, a.viewerId, { text: 'x' })).rejects.toMatchObject({ status: 404 }); expect(() => s.hub.leave(other, a.viewerId, { immediate: true })).toThrow(expect.objectContaining({ status: 404 }));
  const mouse = { action: 'down' as const, button: 'left' as const, column: 4, row: 2, modifiers: 1 }; await s.hub.mouse(identity, a.viewerId, mouse);
  expect(s.gateway.sendCommand).toHaveBeenLastCalledWith('d', 'herdr.terminal.write', expect.objectContaining({ inputs: [{ type: 'mouse', ...mouse }] }), 5000);
  s.gateway.sendCommand.mockResolvedValueOnce({ ok: false, error: { code: 'command_timeout', message: 'late' } }); await expect(s.hub.input(identity, a.viewerId, { text: 'x' })).rejects.toMatchObject({ status: 504, code: 'command_timeout' }); s.hub.close();
});
it('busy 保留错误原文；pending open 期间释放后迟到结果不得复活', async () => {
  const s = setup(); s.gateway.sendCommand.mockResolvedValueOnce({ ok: false, error: { code: 'herdr_terminal_busy', message: 'busy', detail: 'already attached' } });
  const a = s.join(); await vi.advanceTimersByTimeAsync(0); expect(s.events.at(-1)).toMatchObject({ terminal: { state: 'busy', detail: 'already attached' } });
  let resolve!: (v: any) => void; s.gateway.sendCommand.mockImplementationOnce(() => new Promise(r => { resolve = r; })); const opening = s.hub.takeover(identity, a.viewerId);
  s.hub.leave(identity, a.viewerId, { immediate: true }); resolve({ ok: true, payload: {} }); await opening; expect(s.hub.watched('d', 'p')).toBe(false); s.hub.close();
});

it('pending open 期间页尺寸变化，成功后用最新最小值 resize；目录退出时迟到 open 不复活', async () => {
  const s = setup(); let resolve!: (value: any) => void;
  s.gateway.sendCommand.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  s.join(); s.join({ cols: 62, rows: 20 }); resolve({ ok: true, payload: {} }); await vi.advanceTimersByTimeAsync(0);
  expect(s.opens()).toHaveLength(1);
  expect(s.gateway.sendCommand).toHaveBeenLastCalledWith('d', 'herdr.terminal.write', expect.objectContaining({ inputs: [{ type: 'resize', cols: 62, rows: 20 }] }), 5000);
  expect(s.events.at(-1)).toMatchObject({ terminal: { serverStale: true, viewers: 2 } }); s.hub.close();
});
it('只有打开和输入续空闲时间，size 不续；新 full 重置缓存，乱序和跨设备帧丢弃', async () => {
  const s = setup(); const a = s.join(); await vi.advanceTimersByTimeAsync(0);
  s.frame(); s.frame(2, false); s.frame(3); s.frame(2, false);
  expect(s.join().replay.map(f => f.seq)).toEqual([3]);
  await vi.advanceTimersByTimeAsync(599999); await s.hub.size(identity, a.viewerId, { cols: 80, rows: 20 });
  await vi.advanceTimersByTimeAsync(1); expect(s.hub.watched('d', 'p')).toBe(false);
  expect(s.logger.info).toHaveBeenCalledWith('herdr terminal', expect.objectContaining({ deviceId: 'd', paneId: 'p', source: 'local', action: 'release', reason: 'idle_timeout' })); s.hub.close();
});
it('连续超大 full 帧只请求一次刷新，防止同尺寸 resize 无限反馈', async () => {
  const s = setup(); s.join(); await vi.advanceTimersByTimeAsync(0);
  for (const seq of [1, 2, 3]) s.frame(seq, true, 'A'.repeat(520 * 1024));
  expect(s.gateway.sendCommand.mock.calls.filter(c => c[1] === 'herdr.terminal.write')).toHaveLength(1);
  expect(s.join().replay).toEqual([]); s.hub.close();
});
it('resize 失败不把未确认尺寸当成成功；相同目标的后续请求仍能重新送达', async () => {
  const s = setup(); const a = s.join(); await vi.advanceTimersByTimeAsync(0);
  s.gateway.sendCommand.mockResolvedValueOnce({ ok: false, error: { code: 'command_timeout', message: 'late' } });
  await expect(s.hub.size(identity, a.viewerId, { cols: 62, rows: 20 })).rejects.toMatchObject({ code: 'command_timeout' });
  await s.hub.size(identity, a.viewerId, { cols: 62, rows: 20 });
  expect(s.gateway.sendCommand.mock.calls.filter(c => c[1] === 'herdr.terminal.write')).toHaveLength(2); s.hub.close();
});
