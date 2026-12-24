import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EventSourceLike, PushStream } from '../src/lib/stream.ts';

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

/** Stands in for the browser's EventSource. Tests play the server's side. */
class FakeEventSource implements EventSourceLike {
  static opened: FakeEventSource[] = [];

  readonly url: string;
  readyState = CONNECTING;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.opened.push(this);
  }

  static latest(): FakeEventSource {
    const latest = FakeEventSource.opened.at(-1);
    if (!latest) throw new Error('no event source was opened');
    return latest;
  }

  open(): void {
    this.readyState = OPEN;
    this.onopen?.();
  }

  send(data: unknown): void {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }

  /** The connection dropped; the browser will retry by itself. */
  drop(): void {
    this.readyState = CONNECTING;
    this.onerror?.();
  }

  /** The browser gave up, e.g. the server answered 401. */
  fail(): void {
    this.readyState = CLOSED;
    this.onerror?.();
  }

  close(): void {
    this.readyState = CLOSED;
  }
}

/** One PUT /api/stream/:streamId/sessions on its way; the test answers it. */
interface Change {
  streamId: string;
  sessionIds: string[];
  resolve: (held: { sessionIds: string[] }) => void;
  reject: (error: unknown) => void;
}

function setup() {
  const onEvent = vi.fn();
  const onReady = vi.fn();
  const onSubscribed = vi.fn();
  const onGaveUp = vi.fn();
  const onStateChange = vi.fn();
  const changes: Change[] = [];
  const changeSessions = vi.fn(
    (streamId: string, sessionIds: string[]) =>
      new Promise<{ sessionIds: string[] }>((resolve, reject) =>
        changes.push({ streamId, sessionIds, resolve, reject }),
      ),
  );
  const stream = new PushStream({
    createEventSource: (url) => new FakeEventSource(url),
    changeSessions,
    onEvent,
    onReady,
    onSubscribed,
    onGaveUp,
    onStateChange,
    retryDelayMs: 1000,
  });
  return { stream, onEvent, onReady, onSubscribed, onGaveUp, onStateChange, changes, changeSessions };
}

/** Subscription changes are applied together once the current task is done. */
const settle = () => Promise.resolve();

beforeEach(() => {
  FakeEventSource.opened = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('推送通道', () => {
  it('打开页面时先建的连接：登录知道之后接着用，不重连；等着的那段不算断开，接手时还没连上才开始算', async () => {
    vi.useFakeTimers({ now: 1000 });
    const { stream, onReady } = setup();
    stream.startAhead();
    expect(FakeEventSource.opened).toHaveLength(1);
    expect(stream.downSince).toBeUndefined();
    vi.setSystemTime(5000);
    const seen: (number | undefined)[] = [];
    stream.watch(() => seen.push(stream.downSince));
    stream.start();
    expect(stream.downSince).toBe(5000);
    expect(seen).toEqual([5000]);
    // The app drawn twice, or a page opened again: the same connection.
    stream.start();
    stream.startAhead();
    expect(FakeEventSource.opened).toHaveLength(1);

    FakeEventSource.latest().send({ type: 'ready' });
    expect(onReady).toHaveBeenCalledOnce();
    expect(stream.downSince).toBeUndefined();
    vi.setSystemTime(9000);
    FakeEventSource.latest().drop();
    expect(stream.downSince).toBe(9000);
    stream.stop();
  });

  it('先建的连接在登录知道之前就绪：接手时已经连上，不算断开；没登录就停下，再登录另建一条', () => {
    const { stream, onReady } = setup();
    stream.startAhead();
    FakeEventSource.latest().send({ type: 'ready' });
    expect(onReady).toHaveBeenCalledOnce();
    stream.start();
    expect(stream.state).toBe('open');
    expect(stream.downSince).toBeUndefined();
    stream.stop();
    expect(FakeEventSource.latest().readyState).toBe(CLOSED);

    stream.start();
    expect(FakeEventSource.opened).toHaveLength(2);
    expect(stream.downSince).toBeDefined();
    stream.stop();
  });

  it('没有订阅会话时连接不带参数', () => {
    const { stream } = setup();

    stream.start();

    expect(FakeEventSource.latest().url).toBe('/api/stream');
  });

  it('订阅会话后重新连接，带上会话 id；旧连接关闭', async () => {
    const { stream } = setup();
    stream.start();
    const first = FakeEventSource.latest();

    stream.subscribe('ses_b');
    stream.subscribe('ses_a');
    await settle();

    expect(first.readyState).toBe(CLOSED);
    expect(FakeEventSource.opened).toHaveLength(2);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a&sessionId=ses_b');
  });

  it('同一个会话被订阅两次，取消一次后仍然订阅着', async () => {
    const { stream } = setup();
    stream.start();
    const unsubscribeFirst = stream.subscribe('ses_a');
    stream.subscribe('ses_a');
    await settle();
    const opened = FakeEventSource.opened.length;

    unsubscribeFirst();
    await settle();

    expect(FakeEventSource.opened).toHaveLength(opened);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a');
  });

  it('最后一个订阅取消后重新连接，不再带这个会话', async () => {
    const { stream } = setup();
    stream.start();
    const unsubscribe = stream.subscribe('ses_a');
    await settle();

    unsubscribe();
    await settle();

    expect(FakeEventSource.latest().url).toBe('/api/stream');
  });

  it('收到的消息解析后交出去', () => {
    const { stream, onEvent } = setup();
    stream.start();
    const source = FakeEventSource.latest();
    source.open();

    source.send({ type: 'issue.updated', issue: { id: 'iss_1' } });

    expect(onEvent).toHaveBeenCalledWith({ type: 'issue.updated', issue: { id: 'iss_1' } });
  });

  it('不是 JSON 或没有 type 的消息被忽略', () => {
    const { stream, onEvent } = setup();
    stream.start();
    const source = FakeEventSource.latest();

    source.send('not json');
    source.send({ issue: {} });
    source.send(42);

    expect(onEvent).not.toHaveBeenCalled();
  });

  it('每次收到 ready 都通知一次，带上这条连接订阅的会话', async () => {
    const { stream, onReady, onEvent } = setup();
    stream.start();
    stream.subscribe('ses_a');
    await settle();
    const source = FakeEventSource.latest();

    source.send({ type: 'ready' });
    source.drop();
    source.send({ type: 'ready' });

    expect(onReady).toHaveBeenCalledTimes(2);
    expect(onReady).toHaveBeenLastCalledWith(['ses_a']);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('收到 ready 之后才算订阅的会话已经接上', async () => {
    const { stream } = setup();
    stream.start();
    stream.subscribe('ses_a');
    await settle();
    const source = FakeEventSource.latest();

    expect(stream.isReady('ses_a')).toBe(false);
    source.send({ type: 'ready' });
    expect(stream.isReady('ses_a')).toBe(true);
    expect(stream.isReady('ses_b')).toBe(false);

    source.drop();
    expect(stream.isReady('ses_a')).toBe(false);
  });

  it('旧连接上迟到的消息不再处理', async () => {
    const { stream, onEvent, onReady } = setup();
    stream.start();
    const old = FakeEventSource.latest();
    stream.subscribe('ses_a');
    await settle();

    old.send({ type: 'ready' });
    old.send({ type: 'issue.updated', issue: {} });

    expect(onReady).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('报告连接状态：连接中、已连上、断开', () => {
    const { stream, onStateChange } = setup();
    stream.start();
    const source = FakeEventSource.latest();

    source.send({ type: 'ready' });
    source.drop();

    expect(onStateChange.mock.calls.map((call) => call[0])).toEqual(['connecting', 'open', 'connecting']);
    expect(stream.state).toBe('connecting');
  });

  it('浏览器放弃重连时通知出去，过一会儿自己再连', () => {
    vi.useFakeTimers();
    const { stream, onGaveUp } = setup();
    stream.start();

    FakeEventSource.latest().fail();

    expect(onGaveUp).toHaveBeenCalledTimes(1);
    expect(stream.state).toBe('closed');
    expect(FakeEventSource.opened).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.opened).toHaveLength(2);
  });

  it('停止之后不再重连', () => {
    vi.useFakeTimers();
    const { stream } = setup();
    stream.start();
    const source = FakeEventSource.latest();

    source.fail();
    stream.stop();
    vi.advanceTimersByTime(10_000);

    expect(FakeEventSource.opened).toHaveLength(1);
    expect(source.readyState).toBe(CLOSED);
  });

  it('重新连接：关掉旧连接，按同样的订阅再连一次，之后照样收到 ready', async () => {
    const { stream, onReady } = setup();
    stream.start();
    stream.subscribe('ses_a');
    await settle();
    const old = FakeEventSource.latest();
    old.send({ type: 'ready' });

    stream.reconnect();

    expect(old.readyState).toBe(CLOSED);
    expect(FakeEventSource.latest()).not.toBe(old);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a');
    expect(stream.isReady('ses_a')).toBe(false);
    FakeEventSource.latest().send({ type: 'ready' });
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it('停止之后重新连接不起作用', () => {
    const { stream } = setup();
    stream.start();
    stream.stop();

    stream.reconnect();

    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('网络断开时当作通道已断：不再算接上，状态为连接中', async () => {
    const { stream } = setup();
    stream.start();
    stream.subscribe('ses_a');
    await settle();
    FakeEventSource.latest().send({ type: 'ready' });

    stream.networkLost();

    expect(stream.isReady('ses_a')).toBe(false);
    expect(stream.state).toBe('connecting');
  });

  it('停止之后订阅变化不会建立连接', async () => {
    const { stream } = setup();
    stream.start();
    stream.stop();

    stream.subscribe('ses_a');
    await settle();

    expect(FakeEventSource.opened).toHaveLength(1);
  });
});

describe('连接悄悄断掉时自己发现', () => {
  it('45 秒什么消息都没收到时，关掉旧连接重新连', async () => {
    vi.useFakeTimers();
    const { stream } = setup();
    stream.start();
    stream.subscribe('ses_a');
    await settle();
    const old = FakeEventSource.latest();
    old.send({ type: 'ready' });

    vi.advanceTimersByTime(44_999);
    expect(FakeEventSource.latest()).toBe(old);
    vi.advanceTimersByTime(1);

    expect(old.readyState).toBe(CLOSED);
    expect(FakeEventSource.latest()).not.toBe(old);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a');
    expect(stream.state).toBe('connecting');
    expect(stream.isReady('ses_a')).toBe(false);
  });

  it('任何消息都重新计时，包括 ping；ping 不交出去', () => {
    vi.useFakeTimers();
    const { stream, onEvent } = setup();
    stream.start();
    const source = FakeEventSource.latest();
    source.send({ type: 'ready' });

    vi.advanceTimersByTime(30_000);
    source.send({ type: 'ping' });
    vi.advanceTimersByTime(30_000);
    source.send({ type: 'issue.updated', issue: { id: 'iss_1' } });
    vi.advanceTimersByTime(30_000);

    expect(FakeEventSource.opened).toHaveLength(1);
    expect(onEvent.mock.calls.map((call) => call[0].type)).toEqual(['issue.updated']);
  });

  it('连上之前也计时：45 秒还没收到 ready 就重连', () => {
    vi.useFakeTimers();
    const { stream } = setup();
    stream.start();

    vi.advanceTimersByTime(45_000);

    expect(FakeEventSource.opened).toHaveLength(2);
  });

  it('新连接接上之后照常工作，也照常计时', () => {
    vi.useFakeTimers();
    const { stream, onReady } = setup();
    stream.start();
    vi.advanceTimersByTime(45_000);

    FakeEventSource.latest().send({ type: 'ready' });
    vi.advanceTimersByTime(45_000);

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(FakeEventSource.opened).toHaveLength(3);
  });

  it('停止之后不再计时', () => {
    vi.useFakeTimers();
    const { stream } = setup();
    stream.start();

    stream.stop();
    vi.advanceTimersByTime(120_000);

    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('浏览器放弃重连之后按重试间隔重连，不会因为计时多连一次', () => {
    vi.useFakeTimers();
    const { stream } = setup();
    stream.start();
    vi.advanceTimersByTime(40_000);

    FakeEventSource.latest().fail();
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.opened).toHaveLength(2);
    FakeEventSource.latest().send({ type: 'ready' });
    vi.advanceTimersByTime(10_000);

    expect(FakeEventSource.opened).toHaveLength(2);
  });
});

describe('推送通道：从什么时候起连不上（连接提示的宽限从这里算）', () => {
  it('没启动不算；启动后到 ready 之前、断开到接回来之间，是第一次离开的时间', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const { stream } = setup();
    expect(stream.downSince).toBeUndefined();
    stream.start();
    expect(stream.downSince).toBe(1000);
    FakeEventSource.latest().send({ type: 'ready' });
    expect(stream.downSince).toBeUndefined();

    vi.setSystemTime(2000);
    FakeEventSource.latest().drop();
    expect(stream.downSince).toBe(2000);
    vi.setSystemTime(3000);
    FakeEventSource.latest().fail();
    stream.reconnect();
    expect(stream.downSince).toBe(2000);
    FakeEventSource.latest().send({ type: 'ready' });
    expect(stream.downSince).toBeUndefined();

    vi.setSystemTime(4000);
    stream.networkLost();
    expect(stream.downSince).toBe(4000);
  });

  it('停下（退出登录）之后不算连不上；监听者看到的时间已经是新的', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const { stream } = setup();
    const seen: (number | undefined)[] = [];
    stream.watch(() => seen.push(stream.downSince));
    stream.start();
    FakeEventSource.latest().send({ type: 'ready' });
    stream.stop();
    expect(stream.downSince).toBeUndefined();
    expect(seen.at(-1)).toBeUndefined();
    expect(seen[0]).toBe(1000);
  });
});

describe('推送通道：停下时已经是 closed', () => {
  it('放弃重连后停下：时间清掉，监听者知道', () => {
    vi.useFakeTimers();
    const { stream } = setup();
    stream.start();
    FakeEventSource.latest().fail();
    expect(stream.downSince).toBeDefined();
    let told = 0;
    stream.watch(() => (told += 1));
    stream.stop();
    expect(stream.downSince).toBeUndefined();
    expect(told).toBeGreaterThan(0);
  });
});

/** Lets the answer of a change of sessions reach the stream (a promise, then the microtask after it). */
const answered = async () => {
  await settle();
  await settle();
};

describe('推送通道：连接开着时换订阅不重连', () => {
  /** A connection that said ready with this id, subscribed to `sessions`. */
  async function opened(sessions: string[] = ['ses_a'], streamId = 'str_1') {
    const context = setup();
    context.stream.start();
    const unsubscribe = new Map(sessions.map((id) => [id, context.stream.subscribe(id)]));
    await settle();
    FakeEventSource.latest().send({ type: 'ready', streamId });
    context.onReady.mockClear();
    return { ...context, unsubscribe, source: FakeEventSource.latest() };
  }

  it('收到 ready 之后改订阅：发换订阅的请求，带这条连接的 ID 和要看的全部会话；不重连，不再 ready', async () => {
    const { stream, unsubscribe, changes, onReady, source } = await opened(['ses_a']);
    const opens = FakeEventSource.opened.length;

    unsubscribe.get('ses_a')!();
    stream.subscribe('ses_b');
    stream.subscribe('ses_c');
    await settle();

    expect(changes.map(({ streamId, sessionIds }) => [streamId, sessionIds])).toEqual([['str_1', ['ses_b', 'ses_c']]]);
    expect(FakeEventSource.opened).toHaveLength(opens);
    expect(source.readyState).not.toBe(CLOSED);
    expect(onReady).not.toHaveBeenCalled();
  });

  it('换订阅成功：新集合算接上，旧的不算；只把新加的会话交给 onSubscribed', async () => {
    const { stream, unsubscribe, changes, onSubscribed, onReady } = await opened(['ses_a', 'ses_b']);

    unsubscribe.get('ses_a')!();
    stream.subscribe('ses_c');
    await settle();
    expect(stream.isReady('ses_c')).toBe(false);
    expect(stream.isReady('ses_a')).toBe(true);
    changes[0]!.resolve({ sessionIds: ['ses_b', 'ses_c'] });
    await answered();

    expect(stream.isReady('ses_c')).toBe(true);
    expect(stream.isReady('ses_b')).toBe(true);
    expect(stream.isReady('ses_a')).toBe(false);
    expect(onSubscribed).toHaveBeenCalledExactlyOnceWith(['ses_c']);
    expect(onReady).not.toHaveBeenCalled();
    expect(stream.state).toBe('open');
  });

  it('换订阅成功后通知监听者（首读靠它放行）', async () => {
    const { stream, changes } = await opened([]);
    const told = vi.fn();
    stream.watch(told);

    stream.subscribe('ses_a');
    await settle();
    told.mockClear();
    changes[0]!.resolve({ sessionIds: ['ses_a'] });
    await answered();

    expect(told).toHaveBeenCalled();
  });

  it('只退订：照样换订阅，不交出任何会话', async () => {
    const { stream, unsubscribe, changes, onSubscribed } = await opened(['ses_a', 'ses_b']);

    unsubscribe.get('ses_b')!();
    await settle();
    changes[0]!.resolve({ sessionIds: ['ses_a'] });
    await answered();

    expect(changes[0]!.sessionIds).toEqual(['ses_a']);
    expect(stream.isReady('ses_b')).toBe(false);
    expect(onSubscribed).not.toHaveBeenCalled();
  });

  it('换回连接已有的集合：不发请求', async () => {
    const { stream, unsubscribe, changes } = await opened(['ses_a']);

    unsubscribe.get('ses_a')!();
    stream.subscribe('ses_a');
    await settle();

    expect(changes).toHaveLength(0);
  });

  it('同一时间只有一条在途：期间又变了，等它回来再发一次最新的', async () => {
    const { stream, changes, onSubscribed } = await opened(['ses_a']);

    const offB = stream.subscribe('ses_b');
    await settle();
    offB();
    stream.subscribe('ses_c');
    await settle();
    stream.subscribe('ses_d');
    await settle();
    expect(changes).toHaveLength(1);

    changes[0]!.resolve({ sessionIds: ['ses_a', 'ses_b'] });
    await answered();
    expect(changes.map((change) => change.sessionIds)).toEqual([
      ['ses_a', 'ses_b'],
      ['ses_a', 'ses_c', 'ses_d'],
    ]);
    changes[1]!.resolve({ sessionIds: ['ses_a', 'ses_c', 'ses_d'] });
    await answered();

    expect(onSubscribed.mock.calls).toEqual([[['ses_b']], [['ses_c', 'ses_d']]]);
    expect(stream.isReady('ses_b')).toBe(false);
    expect(stream.isReady('ses_d')).toBe(true);
    expect(changes).toHaveLength(2);
  });

  it('换订阅失败：退回重连，地址带要看的全部会话，之后照常 ready', async () => {
    const { stream, changes, source, onReady, onSubscribed } = await opened(['ses_a']);

    stream.subscribe('ses_b');
    await settle();
    changes[0]!.reject(new Error('stream_not_found'));
    await answered();

    expect(source.readyState).toBe(CLOSED);
    expect(FakeEventSource.latest()).not.toBe(source);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a&sessionId=ses_b');
    expect(stream.isReady('ses_a')).toBe(false);
    FakeEventSource.latest().send({ type: 'ready', streamId: 'str_2' });
    expect(onReady).toHaveBeenCalledExactlyOnceWith(['ses_a', 'ses_b']);
    expect(onSubscribed).not.toHaveBeenCalled();
  });

  it('还没收到 ready（不知道连接的 ID）时改订阅：照旧重连', async () => {
    const { stream, changes } = setup();
    stream.start();
    const first = FakeEventSource.latest();

    stream.subscribe('ses_a');
    await settle();

    expect(changes).toHaveLength(0);
    expect(first.readyState).toBe(CLOSED);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a');
  });

  it('换过订阅之后连接断开，浏览器用旧地址自己重连：新的 ready 之后用新的 ID 把订阅换成最新的', async () => {
    const { stream, changes, onReady, onSubscribed, source } = await opened(['ses_a']);
    const offA = stream.subscribe('ses_a');
    stream.subscribe('ses_b');
    offA();
    await settle();
    changes[0]!.resolve({ sessionIds: ['ses_a', 'ses_b'] });
    await answered();
    onSubscribed.mockClear();

    // The browser reconnects with the address the connection was opened with: only ses_a.
    source.drop();
    expect(stream.isReady('ses_b')).toBe(false);
    source.send({ type: 'ready', streamId: 'str_2' });

    expect(onReady).toHaveBeenCalledExactlyOnceWith(['ses_a']);
    expect(stream.isReady('ses_a')).toBe(true);
    expect(stream.isReady('ses_b')).toBe(false);
    await settle();
    expect(changes.map(({ streamId, sessionIds }) => [streamId, sessionIds])).toEqual([
      ['str_1', ['ses_a', 'ses_b']],
      ['str_2', ['ses_a', 'ses_b']],
    ]);
    changes[1]!.resolve({ sessionIds: ['ses_a', 'ses_b'] });
    await answered();
    expect(stream.isReady('ses_b')).toBe(true);
    expect(onSubscribed).toHaveBeenCalledExactlyOnceWith(['ses_b']);
    expect(FakeEventSource.opened).toHaveLength(2);
  });

  it('换订阅在途时连接断了：迟到的成功不算数，新连接 ready 之后按它再换一次', async () => {
    const { stream, changes, onSubscribed, source } = await opened(['ses_a']);
    stream.subscribe('ses_b');
    await settle();

    source.drop();
    changes[0]!.resolve({ sessionIds: ['ses_a', 'ses_b'] });
    await answered();
    expect(stream.isReady('ses_b')).toBe(false);
    expect(onSubscribed).not.toHaveBeenCalled();
    expect(changes).toHaveLength(1);

    source.send({ type: 'ready', streamId: 'str_2' });
    await settle();
    expect(changes.at(-1)).toMatchObject({ streamId: 'str_2', sessionIds: ['ses_a', 'ses_b'] });
  });

  it('换订阅在途时连接断了：迟到的失败不再重连，等新连接', async () => {
    const { stream, changes, source } = await opened(['ses_a']);
    stream.subscribe('ses_b');
    await settle();

    source.drop();
    changes[0]!.reject(new Error('stream_not_found'));
    await answered();

    expect(FakeEventSource.opened).toHaveLength(2);
    expect(source.readyState).not.toBe(CLOSED);
  });

  it('换订阅在途时重新连接（回到前台）：迟到的回答不动新连接', async () => {
    const { stream, changes, onSubscribed } = await opened(['ses_a']);
    stream.subscribe('ses_b');
    await settle();

    stream.reconnect();
    const fresh = FakeEventSource.latest();
    changes[0]!.reject(new Error('network'));
    await answered();

    expect(FakeEventSource.latest()).toBe(fresh);
    expect(fresh.url).toBe('/api/stream?sessionId=ses_a&sessionId=ses_b');
    expect(onSubscribed).not.toHaveBeenCalled();
  });

  it('换订阅在途时连接断了、一直没有回答：浏览器重连 ready 之后照样换订阅', async () => {
    const { stream, changes, source } = await opened(['ses_a']);
    stream.subscribe('ses_b');
    await settle();

    source.drop();
    source.send({ type: 'ready', streamId: 'str_2' });
    await settle();

    expect(changes.map(({ streamId }) => streamId)).toEqual(['str_1', 'str_2']);
  });

  it('停下再启动：上次挂着的换订阅不挡新连接的', async () => {
    const { stream, changes } = await opened(['ses_a']);
    const offB = stream.subscribe('ses_b');
    await settle();

    stream.stop();
    offB();
    stream.start();
    await settle();
    FakeEventSource.latest().send({ type: 'ready', streamId: 'str_2' });
    stream.subscribe('ses_c');
    await settle();

    expect(changes.map(({ streamId, sessionIds }) => [streamId, sessionIds])).toEqual([
      ['str_1', ['ses_a', 'ses_b']],
      ['str_2', ['ses_a', 'ses_c']],
    ]);
  });

  it('停下之后不再换订阅', async () => {
    const { stream, changes } = await opened(['ses_a']);

    stream.stop();
    stream.subscribe('ses_b');
    await settle();

    expect(changes).toHaveLength(0);
  });
});
