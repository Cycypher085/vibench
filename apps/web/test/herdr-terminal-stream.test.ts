import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TerminalStream } from '../src/features/herdr/terminal/stream.ts';
import type { EventSourceLike, StreamGate } from '../src/lib/stream.ts';
import type { HerdrFrame, HerdrTerminalEvent, HerdrTerminalView } from '@vibench/http';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';

const versions = {
  apiVersion: API_VERSION,
  tunnelVersion: TUNNEL_VERSION,
  dispatcherProtocolVersion: 14,
  build: 'test',
};
const terminal: HerdrTerminalView = {
  state: 'live',
  detail: null,
  viewers: 1,
  size: { cols: 62, rows: 20 },
  serverStale: false,
};
const frame: HerdrFrame = { seq: 1, full: true, width: 62, height: 20, bytes: 'YQ==' };
class Source implements EventSourceLike {
  readyState = 1;
  onmessage: EventSourceLike['onmessage'] = null;
  onerror: EventSourceLike['onerror'] = null;
  close = vi.fn();
  emit(event: HerdrTerminalEvent) {
    this.onmessage?.({ data: JSON.stringify(event) } as MessageEvent);
  }
}
function setup() {
  const sources: Source[] = [];
  const urls: string[] = [];
  const release = vi.fn(async () => {});
  const frames = vi.fn();
  const gate = {
    client: versions,
    state: { status: 'equal' },
    ready: vi.fn(async () => ({ status: 'equal' })),
    check: vi.fn(),
    inspectReady: vi.fn(() => true),
    watch: vi.fn(() => () => {}),
  } as unknown as StreamGate;
  const stream = new TerminalStream({
    device: 'dsp_1',
    pane: 'p:1',
    size: { cols: 62, rows: 20 },
    gate,
    createEventSource: (url) => {
      urls.push(url);
      const source = new Source();
      sources.push(source);
      return source;
    },
    release,
    onFrames: frames,
    onChange: vi.fn(),
  });
  const ready = (i = sources.length - 1, replay = [frame]) =>
    sources[i]!.emit({ type: 'ready', versions, viewerId: `viewer${i}`, terminal, replay });
  return { stream, sources, urls, release, frames, gate, ready };
}
describe('终端流生命周期', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it('整屏异步绘制完成才恢复输入；断线后的迟到绘制不能解除 stale', async () => {
    const s = setup();
    let finish!: () => void;
    s.frames.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.ready();
    expect(s.stream.stale).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.stream.stale).toBe(false);
    s.sources[0]!.emit({ type: 'frame', frame });
    s.sources[0]!.onerror?.(new Event('error'));
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.stream.stale).toBe(true);
    s.stream.dispose();
  });
  it('版本 query、ready 后回放，再允许输入；忽略 ready 前的帧', async () => {
    const s = setup();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.urls[0]).toContain(`apiVersion=${API_VERSION}`);
    expect(s.urls[0]).toContain('pane=p%3A1');
    s.sources[0]!.emit({ type: 'frame', frame });
    expect(s.frames).not.toHaveBeenCalled();
    s.ready();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.frames).toHaveBeenCalledWith([frame], true);
    expect(s.stream.stale).toBe(false);
    expect(s.stream.viewerId).toBe('viewer0');
    s.stream.dispose();
    expect(s.release).toHaveBeenCalledWith('viewer0');
  });
  it('断线立即 stale，1–15 秒退避，收到整屏回放后恢复，并删除旧 viewer', async () => {
    const s = setup();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.ready();
    await vi.advanceTimersByTimeAsync(0);
    s.sources[0]!.onerror?.(new Event('error'));
    expect(s.stream.stale).toBe(true);
    expect(s.sources[0]!.close).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(999);
    expect(s.sources).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.sources).toHaveLength(2);
    expect(s.stream.stale).toBe(true);
    s.ready(1, []);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.stream.stale).toBe(true);
    s.sources[1]!.emit({ type: 'frame', frame });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.stream.stale).toBe(false);
    expect(s.release).toHaveBeenCalledWith('viewer0');
    s.stream.dispose();
  });
  it('45 秒静默断开；ping 重置静默时间', async () => {
    const s = setup();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.ready();
    await vi.advanceTimersByTimeAsync(44_000);
    s.sources[0]!.emit({ type: 'ping' });
    await vi.advanceTimersByTimeAsync(44_000);
    expect(s.sources).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.stream.stale).toBe(true);
    s.stream.dispose();
  });
  it('后台满 60 秒释放，前台重新连接；短暂切后台不释放', async () => {
    const s = setup();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.ready();
    await vi.advanceTimersByTimeAsync(0);
    s.stream.setHidden(true);
    await vi.advanceTimersByTimeAsync(30_000);
    s.stream.setHidden(false);
    expect(s.release).not.toHaveBeenCalled();
    s.stream.setHidden(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.release).toHaveBeenCalledWith('viewer0');
    const count = s.sources.length;
    s.stream.setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sources).toHaveLength(count + 1);
    s.stream.dispose();
  });
  it('opening 到 live 仍须等 full 帧，不把旧画面当作恢复', async () => {
    const s = setup();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.sources[0]!.emit({
      type: 'ready',
      viewerId: 'viewer0',
      versions,
      terminal: { ...terminal, state: 'opening' },
      replay: [],
    });
    s.sources[0]!.emit({ type: 'terminal', terminal });
    expect(s.stream.stale).toBe(true);
    s.sources[0]!.emit({ type: 'frame', frame: { ...frame, full: false } });
    expect(s.stream.stale).toBe(true);
    s.sources[0]!.emit({ type: 'frame', frame });
    expect(s.stream.stale).toBe(false);
    s.stream.dispose();
  });
  it('连续失败按 1、2、4、8、15 秒退避；新连接使用最新尺寸', async () => {
    const s = setup();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.stream.setSize({ cols: 90, rows: 35 });
    for (const delay of [1000, 2000, 4000, 8000, 15000, 15000]) {
      s.sources.at(-1)!.onerror?.(new Event('error'));
      const count = s.sources.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(s.sources).toHaveLength(count);
      await vi.advanceTimersByTimeAsync(1);
      expect(s.sources).toHaveLength(count + 1);
    }
    expect(s.urls.at(-1)).toContain('cols=90&rows=35');
    s.stream.dispose();
  });
  it('BFCache 恢复可重新 start，重复 start 不再开 source', async () => {
    const s = setup();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.ready();
    s.stream.dispose();
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sources).toHaveLength(2);
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sources).toHaveLength(2);
    s.stream.dispose();
  });
  it('版本不符时不消费回放；停止后的迟到 ready 不复活', async () => {
    const s = setup();
    vi.mocked(s.gate.inspectReady).mockReturnValue(false);
    s.stream.start();
    await vi.advanceTimersByTimeAsync(0);
    s.ready();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.frames).not.toHaveBeenCalled();
    expect(s.stream.stale).toBe(true);
    s.stream.dispose();
    s.ready();
    expect(s.stream.viewerId).toBeUndefined();
  });
});
