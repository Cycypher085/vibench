import type { AddressInfo } from 'node:net';
import {
  type CommandName,
  type CommandPayload,
  type DispatcherMessage,
  type Hello,
  type Result,
  type SessionsDownMessage,
  type SessionsReplicaMessage,
  type SessionsUpMessage,
  type Welcome,
  DISPATCHER_WS_PATH,
  PROTOCOL_VERSION,
  parseDispatcherMessage,
} from '@vibench/protocol';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { describe, expect, it, onTestFinished } from '@vibench/test-kit';
import { type WebSocket, WebSocketServer } from 'ws-npm';
import { FakeDispatcher, type FakeDispatcherOptions } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { waitFor } from './support/wait.ts';

// The fake dispatcher's sessions on its device (phase 5 of the runtime layering, step 10), over the real wire
// against a server end that does what the protocol asks: until step 11 the Server answers every replica and
// event with `unknown`, so it cannot show that they arrive.

const fixture = loadFixture<{ payload: CommandPayload<'sessions.open'> }>('command.sessions.open').payload;
const SESSION = fixture.sessionId;

type Replica = { seq: number; session?: Record<string, unknown>; items: Map<number, Record<string, unknown>> };
type EventFrame = Extract<SessionsUpMessage, { kind: 'sessions.event' }>;

/** The server's end: welcomes, sends commands, keeps the copy and the events it was pushed, acknowledges them. */
class ScriptedGateway {
  readonly replicas = new Map<string, Replica>();
  readonly events: EventFrame[] = [];
  readonly results: Result[] = [];
  readonly hellos: Hello[] = [];
  synced = 0;
  /** While set, the acknowledgements are kept here instead of sent. */
  heldAcks: (() => void)[] | undefined;
  /** Set to true to keep the next welcome back; releaseWelcome() sends it. */
  holdWelcome = false;
  releaseWelcome: () => void = () => {};
  private socket: WebSocket | undefined;
  private commands = 0;
  readonly url: string;

  private constructor(server: WebSocketServer) {
    this.url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    server.on('connection', (socket) => {
      this.socket = socket;
      socket.on('message', (data) => this.receive(socket, parseDispatcherMessage(data.toString())));
    });
  }

  static async listen(): Promise<ScriptedGateway> {
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0, path: DISPATCHER_WS_PATH });
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    onTestFinished(() => {
      for (const socket of server.clients) socket.terminate();
      server.close();
    });
    return new ScriptedGateway(server);
  }

  /** Connects a fake dispatcher and waits until it has said it is in step. */
  async connect(options: Partial<FakeDispatcherOptions> = {}): Promise<FakeDispatcher> {
    const before = this.synced;
    const dispatcher = await FakeDispatcher.connect({
      url: this.url,
      ...options,
      prepare: (fake) => {
        fake.replyWith('repo.status', 'result.repo.status');
        options.prepare?.(fake);
      },
    });
    onTestFinished(() => dispatcher.close());
    if (this.hellos.at(-1)!.sessionsStore.state === 'ready')
      await waitFor(() => this.synced > before, 'sessions.synced');
    return dispatcher;
  }

  /** A message of the server's that answers nothing the device sent. */
  push(message: SessionsDownMessage): void {
    this.socket!.send(JSON.stringify(message));
  }

  /** Writes a command and returns its id. */
  write<Name extends CommandName>(name: Name, payload: CommandPayload<Name>): string {
    const id = `cmd_${++this.commands}`;
    this.socket!.send(JSON.stringify({ kind: 'command', id, name, payload }));
    return id;
  }

  resultOf(id: string): Promise<Result> {
    return waitFor(() => this.results.find((result) => result.id === id), `result of ${id}`);
  }

  command<Name extends CommandName>(name: Name, payload: CommandPayload<Name>): Promise<Result> {
    return this.resultOf(this.write(name, payload));
  }

  /** The kinds of the events pushed of a session, in order. */
  kinds(sessionId = SESSION): string[] {
    return this.events.filter((frame) => frame.sessionId === sessionId).map((frame) => frame.event);
  }

  items(sessionId = SESSION): Record<string, unknown>[] {
    return [...(this.replicas.get(sessionId)?.items.values() ?? [])];
  }

  private receive(socket: WebSocket, message: DispatcherMessage): void {
    const answer = (reply: unknown) => {
      const write = () => socket.send(JSON.stringify(reply));
      if (this.heldAcks && message.kind !== 'hello') this.heldAcks.push(write);
      else write();
    };
    if (message.kind === 'hello') {
      this.hellos.push(message);
      const welcome = loadFixture<Welcome>('welcome');
      const sync = message.sync.map(({ sessionId }) => {
        const at = this.replicas.get(sessionId)?.seq ?? 0;
        const eventId = Math.max(0, ...this.events.filter((f) => f.sessionId === sessionId).map((f) => f.id));
        return { sessionId, known: true, replicaSeq: at, seenSeq: at, eventId };
      });
      const write = () => answer({ ...welcome, protocolVersion: PROTOCOL_VERSION, sessions: [], sync });
      if (this.holdWelcome) this.releaseWelcome = write;
      else write();
      this.holdWelcome = false;
    } else if (message.kind === 'result') this.results.push(message);
    else if (message.kind === 'sessions.synced') this.synced++;
    else if (message.kind === 'sessions.replica') this.keep(message, answer);
    else if (message.kind === 'sessions.event') {
      this.events.push(message);
      answer({ kind: 'sessions.event.ack', sessionId: message.sessionId, id: message.id });
    }
  }

  private keep(frame: SessionsReplicaMessage, answer: (reply: unknown) => void): void {
    const replica: Replica = this.replicas.get(frame.sessionId) ?? { seq: 0, items: new Map() };
    this.replicas.set(frame.sessionId, replica);
    for (const item of frame.items) replica.items.set(item.id, item);
    if (!frame.last) return;
    replica.session = frame.session;
    replica.seq = frame.seq;
    answer({ kind: 'sessions.replica.ack', sessionId: frame.sessionId, seq: frame.seq });
  }
}

/** The open of a Claude session that needs the server (an MCP server of its own), so it waits to be in step. */
function open(overrides: Partial<CommandPayload<'sessions.open'>> = {}): CommandPayload<'sessions.open'> {
  const options = {
    ...fixture.options,
    observeGit: false,
    launch: { mcpServers: [{ name: 'coordinator', path: '/mcp' }] },
  };
  return { ...fixture, options, ...overrides };
}

const send = (text: string, inputId = '3f2c8a1e-6b7d-4c9a-8e21-5d4f0b9a7c63') => ({
  sessionId: SESSION,
  inputId,
  text,
});

/** The session's process reports these, one by one, and the server has each before the next. */
async function emit(dispatcher: FakeDispatcher, natives: NativeEvent[]): Promise<void> {
  for (const native of natives) {
    const name = native.name === 'session.message' ? 'event.session.message.assistant' : `event.${native.name}`;
    const event = dispatcher.emit(name, { sessionId: SESSION, name: native.name, payload: native.payload } as never);
    await dispatcher.waitForAck(SESSION, event.seq);
  }
}

/** A session opened on the device, its process started and its first input handed over. */
async function working(gateway: ScriptedGateway, dispatcher: FakeDispatcher): Promise<string> {
  expect(await gateway.command('sessions.open', open())).toMatchObject({ ok: true });
  await dispatcher.waitForCommand('session.start');
  await emit(dispatcher, [claude.started()]);
  expect(await gateway.command('sessions.send', send('add the login route'))).toMatchObject({ ok: true });
  const sent = await dispatcher.waitForCommand('session.send');
  await emit(dispatcher, claude.taken(sent.payload.inputId!, sent.payload.text));
  return sent.payload.inputId!;
}

describe('FakeDispatcher：设备上的会话', () => {
  it('sessions.open、sessions.send：起进程和送输入进脚本，Server 收到副本和事件', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();

    const inputId = await working(gateway, dispatcher);
    await emit(dispatcher, claude.turn({ reply: 'done', inputs: [inputId] }));
    await waitFor(() => gateway.kinds().includes('turn_ended'), 'turn_ended');

    expect(gateway.hellos[0]!.sessionsStore).toMatchObject({ state: 'ready', id: expect.any(String) });
    expect(dispatcher.commandsNamed('session.start')[0]!.payload).toMatchObject({
      sessionId: SESSION,
      cwd: fixture.options.cwd,
      mcpServers: [{ name: 'coordinator', url: expect.stringContaining('http://127.0.0.1:4620/mcp') }],
    });
    expect(dispatcher.commandsNamed('session.send').map((c) => c.payload.text)).toEqual(['add the login route']);
    expect(gateway.replicas.get(SESSION)!.session).toMatchObject({ id: SESSION, status: 'running', turnCount: 1 });
    expect(gateway.items()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'user_message', inputUuid: inputId, delivery: 'delivered' }),
        expect.objectContaining({ kind: 'assistant_text', data: expect.objectContaining({ text: 'done' }) }),
      ]),
    );
  });

  it('脚本照样管设备里的进程：启动失败的结果交给会话包', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    dispatcher.replyWith('session.start', 'result.session.start.error');

    await gateway.command('sessions.open', open());

    await waitFor(() => gateway.kinds().includes('start_failed'), 'start_failed');
    expect(gateway.replicas.get(SESSION)!.session).toMatchObject({ status: 'ended' });
  });

  it('hold 住设备里的 session.send：release 之前输入还在送', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    const release = dispatcher.hold('session.send');
    await gateway.command('sessions.open', open());
    await dispatcher.waitForCommand('session.start');
    await emit(dispatcher, [claude.started()]);
    await gateway.command('sessions.send', send('go'));
    await dispatcher.waitForCommand('session.send');
    const delivery = () => gateway.items().find((item) => item.kind === 'user_message')?.delivery;
    await waitFor(() => delivery() === 'sending', 'sending');

    release();

    await waitFor(() => delivery() === 'delivered', 'delivered');
  });

  it('同一台机器重连：进程还在，事件接着编号', async () => {
    const gateway = await ScriptedGateway.listen();
    const first = await gateway.connect();
    const inputId = await working(gateway, first);
    first.terminate();

    const second = await gateway.connect({ machine: first.machine });
    await emit(second, claude.turn({ reply: 'still here', inputs: [inputId] }));

    expect(gateway.replicas.get(SESSION)!.session).toMatchObject({ status: 'running', turnCount: 1 });
    expect(second.commandsNamed('session.start')).toEqual([]);
  });

  it('断开期间进程照常，事件在重连后补到', async () => {
    const gateway = await ScriptedGateway.listen();
    const first = await gateway.connect();
    const inputId = await working(gateway, first);
    first.terminate();
    for (const native of claude.turn({ reply: 'while away', inputs: [inputId] }))
      first.emit('event.session.message.assistant', { sessionId: SESSION, payload: native.payload } as never);

    await gateway.connect({ machine: first.machine });

    await waitFor(() => gateway.kinds().includes('turn_ended'), 'turn_ended');
    expect(gateway.items()).toContainEqual(
      expect.objectContaining({ kind: 'assistant_text', data: expect.objectContaining({ text: 'while away' }) }),
    );
  });

  it('restarted：新的 Dispatcher 进程，原来的进程记成丢了', async () => {
    const gateway = await ScriptedGateway.listen();
    const first = await gateway.connect();
    await working(gateway, first);
    first.terminate();

    await gateway.connect({ machine: first.machine, restarted: true });

    await waitFor(() => gateway.kinds().includes('ended'), 'ended');
    expect(gateway.events.find((frame) => frame.event === 'ended')!.payload).toMatchObject({ reason: 'lost' });
  });

  it('loseAnswer：命令在设备上做了，答复没回来；重发拿到答复，不做第二遍', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    dispatcher.loseAnswer('sessions.open');
    const lost = gateway.write('sessions.open', open());
    await dispatcher.waitForCommand('session.start');
    await emit(dispatcher, [claude.started()]);
    expect(gateway.results.find((result) => result.id === lost)).toBeUndefined();

    const other = await gateway.connect({ machine: dispatcher.machine });
    const again = await gateway.command('sessions.open', open());

    expect(again).toMatchObject({ ok: true });
    expect([...dispatcher.commandsNamed('session.start'), ...other.commandsNamed('session.start')]).toHaveLength(1);
  });

  it('会话包拒绝的命令回它的错误码', async () => {
    const gateway = await ScriptedGateway.listen();
    await gateway.connect();

    const result = await gateway.command('sessions.stop', {
      sessionId: 'as_01K9C0N2P3Q4R5S6T7V8W9X0Z9',
      commandId: '9a0c2b4e-1d3f-4a5b-8c7d-6e9f0a1b2c3d',
    });

    expect(result).toMatchObject({ ok: false, error: { code: 'session_not_found' } });
  });

  it('hello 报设备库不可用时，四条命令回 store_unavailable', async () => {
    const gateway = await ScriptedGateway.listen();
    await gateway.connect({ hello: { sessionsStore: { state: 'unavailable', reason: 'not_implemented' } } });

    const result = await gateway.command('sessions.open', open());

    expect(result).toMatchObject({ ok: false, error: { code: 'store_unavailable' } });
  });

  it('Claude 暂停着不起进程；解除后的下一个 tick 起', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    const guard = (state: 'halted' | 'clear') =>
      dispatcher.send({ kind: 'claude.guard', guard: { state, reason: state, changedAt: new Date().toISOString() } });
    guard('halted');
    await gateway.command('sessions.open', open());
    await waitFor(() => gateway.replicas.get(SESSION)?.session, 'the session in the copy');
    dispatcher.tick();
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);

    guard('clear');
    dispatcher.tick();

    expect((await dispatcher.waitForCommand('session.start')).payload.sessionId).toBe(SESSION);
  });

  it('waitForAck 等到 Server 确认了这个事件改过的副本', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    await working(gateway, dispatcher);
    gateway.heldAcks = [];
    const event = dispatcher.emit('event.session.message.assistant', { sessionId: SESSION });
    let done = false;
    const acked = dispatcher.waitForAck(SESSION, event.seq).then(() => (done = true));

    await waitFor(() => gateway.heldAcks!.length > 0, 'the batch the server has not answered');
    expect(done).toBe(false);
    const held = gateway.heldAcks;
    gateway.heldAcks = undefined;
    for (const write of held) write();

    expect(await acked).toBe(true);
  });

  it('设备一帧都没发出去时也收得到 Server 发下来的消息；dropDown 照样丢', async () => {
    const gateway = await ScriptedGateway.listen();
    const first = await gateway.connect();
    await working(gateway, first);
    first.terminate();
    const { device } = first.machine!;
    device.dropUp = () => true;
    device.dropDown = () => true;
    const second = await FakeDispatcher.connect({ url: gateway.url, machine: first.machine });
    onTestFinished(() => second.close());
    // The server does not know the session: the device that hears it stops the process and lets go.
    const unknown = { kind: 'sessions.replica.ack', sessionId: SESSION, seq: 0, unknown: true } as const;
    gateway.push(unknown);
    // A command answered after it: the message before it has arrived.
    await gateway.command('agent.inspect', { agent: 'claude' });
    expect(second.commandsNamed('session.stop')).toEqual([]);

    device.dropDown = undefined;
    gateway.push(unknown);

    expect((await second.waitForCommand('session.stop')).payload.sessionId).toBe(SESSION);
  });

  it('hello 发出之后、welcome 到之前设备上新开的会话：welcome 到了照常推上去', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await FakeDispatcher.open({ url: gateway.url });
    onTestFinished(() => dispatcher.close());
    gateway.holdWelcome = true;
    dispatcher.sendHello();
    await waitFor(() => gateway.hellos.length === 1, 'hello');
    expect(dispatcher.machine!.device.command('sessions.open', open())).toMatchObject({ ok: true });

    gateway.releaseWelcome();

    await waitFor(() => gateway.replicas.get(SESSION)?.session, 'the session in the copy');
    expect(gateway.replicas.get(SESSION)!.session).toMatchObject({ status: 'starting', stopRequested: false });
    expect((await dispatcher.waitForCommand('session.start')).payload.sessionId).toBe(SESSION);
  });

  // B10: no event goes over the wire any more, so one for a session the device does not have is a mistake of the test.
  it('不在设备上的会话，事件不走线上，直接报错', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();

    expect(() => dispatcher.emit('event.session.started', { sessionId: 'as_01K9C0N2P3Q4R5S6T7V8W9X0Z9' })).toThrow(
      /does not run on this device/,
    );
  });
});

// Phase 6 step A7: the device's own runner is told compact and stopTask as the protocol names them, answered by the
// same script as the wire's, so a test scripts these two as it scripts send.
describe('FakeDispatcher：设备上的 session.compact 和 session.stop_task', () => {
  it('sessions.compact：设备的 runner 发出 session.compact，脚本的回答交回会话包', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    const inputId = await working(gateway, dispatcher);
    await emit(dispatcher, claude.turn({ reply: 'done', inputs: [inputId] }));
    await waitFor(() => gateway.kinds().includes('turn_ended'), 'turn_ended');
    const commandId = '7d1c9e0a-3b52-4f6e-8a14-2c9d5e7b0f31';

    expect(await gateway.command('sessions.compact', { sessionId: SESSION, commandId })).toMatchObject({ ok: true });

    const compact = await dispatcher.waitForCommand('session.compact');
    expect(compact.payload).toEqual({ sessionId: SESSION });
    await waitFor(() => gateway.replicas.get(SESSION)!.session?.compacting, 'compacting');
  });

  it('设备的 runner 对 session.compact 的回答是脚本里的：失败的码原样交回', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    await working(gateway, dispatcher);
    dispatcher.on('session.compact', (c) => ({
      kind: 'result',
      name: c.name,
      ok: false,
      error: { code: 'capability_unavailable', message: 'no' },
    }));

    const result = await dispatcher.machine!.device.runner.compact(dispatcher.machine!.id, SESSION);

    expect(result).toMatchObject({ ok: false, error: { code: 'capability_unavailable' } });
    expect(dispatcher.commandsNamed('session.compact')).toHaveLength(1);
  });

  it('runner 的 stopTask：发出的是 session.stop_task，带会话和任务号', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    await working(gateway, dispatcher);

    const result = await dispatcher.machine!.device.runner.stopTask(dispatcher.machine!.id, SESSION, 'bg-1');

    expect(result).toEqual({ ok: true, value: undefined });
    expect(dispatcher.commandsNamed('session.stop_task').map((c) => c.payload)).toEqual([
      { sessionId: SESSION, taskId: 'bg-1' },
    ]);
  });

  it('hold 住设备里的 session.stop_task：release 之前 runner 的调用没有结果', async () => {
    const gateway = await ScriptedGateway.listen();
    const dispatcher = await gateway.connect();
    await working(gateway, dispatcher);
    const release = dispatcher.hold('session.stop_task');
    let result: unknown;
    void dispatcher.machine!.device.runner.stopTask(dispatcher.machine!.id, SESSION, 'bg-1').then((r) => (result = r));
    await dispatcher.waitForCommand('session.stop_task');
    expect(result).toBeUndefined();

    release();

    await waitFor(() => result !== undefined, 'the answer');
    expect(result).toEqual({ ok: true, value: undefined });
  });
});
