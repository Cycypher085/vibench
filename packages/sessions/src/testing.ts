import type { JsonObject } from '@vibench/protocol';
import type { SessionsHost } from './host.ts';
import type {
  DeviceFileRef,
  GitStatus,
  LocalCommandPayload,
  RunnerError,
  RunnerResult,
  SessionEndReason,
  SessionEvent,
  SessionRunner,
} from './runner.ts';
import type { SessionsHello, WelcomeSession } from './reconcile.ts';
import { createSessions, type Sessions } from './sessions.ts';
import type { SessionsEvent } from './types.ts';

// @vibench/sessions/testing: for the tests of the package's users (kb/plans/coordinator/sessions-package.md
// 「./testing 入口」). A SessionRunner that records the commands and lets each be held or fail, devices
// that go offline, connect with a hello and resend their events (their log outlives a server restart),
// claude's and Codex's native messages for a turn, a server restart, an event handed over twice.

export type FakeFileCommandName = 'statAttachment' | 'writeAttachment' | 'statPath' | 'readBytes';
export type FakeCommandName =
  | 'start'
  | 'send'
  | 'interrupt'
  | 'stop'
  | 'answer'
  | 'compact'
  | 'stopTask'
  | 'gitStatus'
  | FakeFileCommandName;

export interface FakeCommand {
  name: FakeCommandName;
  deviceId: string;
  /** The session, the path git or a file command was asked about (an attachment: `<scope>/<itemId>/<name>`). */
  target: string;
  payload: unknown;
  /** The time the file command was given to wait for its answer; undefined: the runner's own. */
  timeoutMs?: number;
  done: boolean;
  result?: RunnerResult<unknown>;
  /** Sends the result of a held command; the runner's default when none is given. */
  resolve(result?: RunnerResult<unknown>): void;
}

export const fail = (code: string, message = code): RunnerResult<never> => ({ ok: false, error: { code, message } });

export class FakeRunner implements SessionRunner {
  readonly commands: FakeCommand[] = [];
  readonly devices = new Map<string, FakeDevice>();
  private readonly held = new Set<FakeCommandName>();
  private readonly queued = new Map<FakeCommandName, RunnerResult<unknown>[]>();
  private readonly repos = new Map<string, GitStatus | RunnerError>();
  /** What git says of a path nobody set. */
  defaultGit: GitStatus | RunnerError = { currentBranch: 'main', head: 'c0ffee0', dirty: 0 };
  /** Called with each command as it arrives, before it is answered (a test changes a file or the clock here). */
  before?: (command: FakeCommand) => void;
  /** Files of the attachment roots, by `<deviceId>/<scope>/<itemId>/<name>`. */
  private readonly attachments = new Map<string, DeviceAttachment>();
  /** The chunks of the attachments being written, by the same key. */
  private readonly parts = new Map<string, { received: number; chunks: Uint8Array[] }>();
  /** Plain files of the devices, by `<deviceId>:<path>`: their bytes (undefined: a directory) and modification time. */
  private readonly plain = new Map<string, DevicePlainFile>();
  private readonly seen = new Map<FakeCommandName, number>();
  private readonly nth = new Map<string, RunnerResult<unknown>>();
  /** The root attachments go under. */
  attachmentRoot = '/attachments';

  device(id: string): FakeDevice {
    let device = this.devices.get(id);
    if (!device) {
      device = new FakeDevice(id);
      this.devices.set(id, device);
    }
    return device;
  }

  online(deviceId: string): boolean {
    return this.devices.get(deviceId)?.connected ?? false;
  }

  /** Commands of this kind wait for resolve() from now on. */
  hold(name: FakeCommandName): void {
    this.held.add(name);
  }

  /** Commands of this kind answer at once again; held ones get their default. */
  release(name: FakeCommandName): void {
    this.held.delete(name);
    for (const command of this.pending(name)) command.resolve();
  }

  /** The next command of this kind gets this result (in this order, before holding). */
  next(name: FakeCommandName, result: RunnerResult<unknown>): void {
    this.queued.set(name, [...(this.queued.get(name) ?? []), result]);
  }

  git(path: string, status: GitStatus | RunnerError): void {
    this.repos.set(path, status);
  }

  /** The nth (from 0, counted over all of them) command of this kind gets this result, whatever else is queued. */
  failNth(name: FakeCommandName, n: number, result: RunnerResult<unknown>): void {
    this.nth.set(`${name}:${n}`, result);
  }

  /** The attachment is on the device already (size and sha256 as given): statAttachment says present. */
  putAttachment(deviceId: string, ref: DeviceFileRef, bytes: Uint8Array = new Uint8Array(ref.size)): string {
    const path = this.attachmentPath(ref);
    this.attachments.set(attachmentKey(deviceId, ref), { path, size: ref.size, sha256: ref.sha256, bytes });
    return path;
  }

  /** What the device holds of the attachment, whole: undefined when it is not (or not complete) there. */
  attachment(deviceId: string, ref: Pick<DeviceFileRef, 'scope' | 'itemId' | 'name'>): DeviceAttachment | undefined {
    return this.attachments.get(attachmentKey(deviceId, ref));
  }

  /** A plain file at an absolute path; the second call with the same path changes it (and its time, unless given). */
  putFile(deviceId: string, path: string, content: Uint8Array | string, modifiedAt?: string): void {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    const old = this.plain.get(`${deviceId}:${path}`);
    this.plain.set(`${deviceId}:${path}`, { bytes, modifiedAt: modifiedAt ?? bumped(old?.modifiedAt) });
  }

  /** The path is a directory. */
  putDirectory(deviceId: string, path: string): void {
    this.plain.set(`${deviceId}:${path}`, { bytes: undefined, modifiedAt: bumped(undefined) });
  }

  /** Only the modification time of a file changes. */
  touchFile(deviceId: string, path: string, modifiedAt?: string): void {
    const file = this.plain.get(`${deviceId}:${path}`);
    if (file) file.modifiedAt = modifiedAt ?? bumped(file.modifiedAt);
  }

  removeFile(deviceId: string, path: string): void {
    this.plain.delete(`${deviceId}:${path}`);
  }

  private attachmentPath(ref: Pick<DeviceFileRef, 'scope' | 'itemId' | 'name'>): string {
    return `${this.attachmentRoot}/${ref.scope}/${ref.itemId}/${ref.name}`;
  }

  pending(name?: FakeCommandName): FakeCommand[] {
    return this.commands.filter((command) => !command.done && (name === undefined || command.name === name));
  }

  of(name: FakeCommandName, target?: string): FakeCommand[] {
    return this.commands.filter(
      (command) => command.name === name && (target === undefined || command.target === target),
    );
  }

  /** The order commands went out in, as "send:<text>", "interrupt", "stop", "start". */
  order(sessionId: string): string[] {
    return this.commands
      .filter((command) => command.target === sessionId && command.name !== 'gitStatus')
      .map((command) =>
        command.name === 'send' ? `send:${(command.payload as LocalCommandPayload<'session.send'>).text}` : command.name,
      );
  }

  /** The inputId of the input sent with this text. */
  inputId(sessionId: string, text: string): string {
    const send = this.of('send', sessionId).find(
      (command) => (command.payload as LocalCommandPayload<'session.send'>).text === text,
    );
    const id = (send?.payload as LocalCommandPayload<'session.send'> | undefined)?.inputId;
    if (!id) throw new Error(`no input "${text}" was sent to ${sessionId}`);
    return id;
  }

  start(deviceId: string, payload: LocalCommandPayload<'session.start'>): Promise<RunnerResult> {
    const device = this.device(deviceId);
    return this.run(
      'start',
      deviceId,
      payload.sessionId,
      payload,
      device.refusal(payload.agent) ?? { ok: true, value: undefined },
      (result) => {
        if (result.ok) device.opened(payload.sessionId, payload.firstSeq ?? 1, payload.agent);
      },
    );
  }

  send(deviceId: string, payload: LocalCommandPayload<'session.send'>): Promise<RunnerResult> {
    const device = this.device(deviceId);
    const agent = device.sessions.get(payload.sessionId)?.agent;
    return this.run(
      'send',
      deviceId,
      payload.sessionId,
      payload,
      device.refusal(agent) ?? { ok: true, value: undefined },
    );
  }

  interrupt(deviceId: string, sessionId: string): Promise<RunnerResult> {
    return this.run('interrupt', deviceId, sessionId, { sessionId }, { ok: true, value: undefined });
  }

  stop(deviceId: string, sessionId: string): Promise<RunnerResult> {
    return this.run('stop', deviceId, sessionId, { sessionId }, { ok: true, value: undefined });
  }

  answer(deviceId: string, sessionId: string, requestId: string, response: JsonObject): Promise<RunnerResult> {
    return this.run('answer', deviceId, sessionId, { sessionId, requestId, response }, { ok: true, value: undefined });
  }

  compact(deviceId: string, sessionId: string): Promise<RunnerResult> {
    const device = this.device(deviceId);
    const agent = device.sessions.get(sessionId)?.agent;
    return this.run('compact', deviceId, sessionId, { sessionId }, device.refusal(agent) ?? { ok: true, value: undefined });
  }

  stopTask(deviceId: string, sessionId: string, taskId: string): Promise<RunnerResult> {
    return this.run('stopTask', deviceId, sessionId, { sessionId, taskId }, { ok: true, value: undefined });
  }

  gitStatus(deviceId: string, path: string): Promise<RunnerResult<GitStatus>> {
    const status = this.repos.get(path) ?? this.defaultGit;
    const fallback: RunnerResult<GitStatus> =
      'code' in status ? { ok: false, error: status } : { ok: true, value: status };
    return this.run('gitStatus', deviceId, path, { path }, fallback) as Promise<RunnerResult<GitStatus>>;
  }

  statAttachment(
    deviceId: string,
    ref: DeviceFileRef,
    timeoutMs?: number,
  ): Promise<RunnerResult<{ path: string; present: boolean }>> {
    return this.runFile('statAttachment', deviceId, this.attachmentTarget(ref), ref, timeoutMs, () => {
      const there = this.attachments.get(attachmentKey(deviceId, ref));
      return {
        ok: true,
        value: { path: this.attachmentPath(ref), present: there?.size === ref.size && there.sha256 === ref.sha256 },
      };
    });
  }

  writeAttachment(
    deviceId: string,
    chunk: DeviceFileRef & { offset: number; bytes: Uint8Array },
    timeoutMs?: number,
  ): Promise<RunnerResult<{ path: string; complete: boolean }>> {
    return this.runFile('writeAttachment', deviceId, this.attachmentTarget(chunk), chunk, timeoutMs, async (): Promise<RunnerResult<{ path: string; complete: boolean }>> => {
      const key = attachmentKey(deviceId, chunk);
      const path = this.attachmentPath(chunk);
      if (chunk.offset === 0) this.parts.set(key, { received: 0, chunks: [] });
      const part = this.parts.get(key);
      if (!part || part.received !== chunk.offset) return fail('invalid_command', `chunk at ${chunk.offset} out of order`);
      if (chunk.offset + chunk.bytes.length > chunk.size) return fail('invalid_command', 'chunk runs past size');
      part.chunks.push(chunk.bytes);
      part.received += chunk.bytes.length;
      if (part.received < chunk.size) return { ok: true, value: { path, complete: false } };
      const bytes = concat(part.chunks);
      this.parts.delete(key);
      if ((await sha256Hex(bytes)) !== chunk.sha256) return fail('checksum_mismatch', 'the file does not have its sha256');
      this.attachments.set(key, { path, size: chunk.size, sha256: chunk.sha256, bytes });
      return { ok: true, value: { path, complete: true } };
    });
  }

  statPath(
    deviceId: string,
    request: { path: string; hash?: boolean },
    timeoutMs?: number,
  ): Promise<RunnerResult<{ size: number; modifiedAt: string; sha256?: string }>> {
    return this.runFile('statPath', deviceId, request.path, request, timeoutMs, async (): Promise<RunnerResult<{ size: number; modifiedAt: string; sha256?: string }>> => {
      const file = this.plain.get(`${deviceId}:${request.path}`);
      if (!file) return fail('path_not_found', `no such file: ${request.path}`);
      if (!file.bytes) return fail('not_a_file', `not a regular file: ${request.path}`);
      const sha256 = request.hash ? await sha256Hex(file.bytes) : undefined;
      return {
        ok: true,
        value: { size: file.bytes.length, modifiedAt: file.modifiedAt, ...(sha256 ? { sha256 } : {}) },
      };
    });
  }

  readBytes(
    deviceId: string,
    request: { path: string; offset: number; length: number },
    timeoutMs?: number,
  ): Promise<RunnerResult<{ size: number; modifiedAt: string; bytes: Uint8Array; eof: boolean }>> {
    return this.runFile('readBytes', deviceId, request.path, request, timeoutMs, () => {
      const file = this.plain.get(`${deviceId}:${request.path}`);
      if (!file) return fail('path_not_found', `no such file: ${request.path}`);
      if (!file.bytes) return fail('not_a_file', `not a regular file: ${request.path}`);
      const bytes = file.bytes.slice(request.offset, request.offset + request.length);
      return {
        ok: true,
        value: {
          size: file.bytes.length,
          modifiedAt: file.modifiedAt,
          bytes,
          eof: request.offset + bytes.length >= file.bytes.length,
        },
      };
    });
  }

  private attachmentTarget(ref: Pick<DeviceFileRef, 'scope' | 'itemId' | 'name'>): string {
    return `${ref.scope}/${ref.itemId}/${ref.name}`;
  }

  /** A file command: an offline device refuses it; otherwise what the device holds says what it answers, when it answers. */
  private runFile<T>(
    name: FakeFileCommandName,
    deviceId: string,
    target: string,
    payload: unknown,
    timeoutMs: number | undefined,
    answer: () => RunnerResult<T> | Promise<RunnerResult<T>>,
  ): Promise<RunnerResult<T>> {
    const offline = this.online(deviceId) ? undefined : fail('dispatcher_offline', 'Dispatcher is offline');
    return this.run(name, deviceId, target, payload, offline ?? answer, undefined, timeoutMs);
  }

  private run<T>(
    name: FakeCommandName,
    deviceId: string,
    target: string,
    payload: unknown,
    fallback: RunnerResult<T> | (() => RunnerResult<T> | Promise<RunnerResult<T>>),
    effect?: (result: RunnerResult<unknown>) => void,
    timeoutMs?: number,
  ): Promise<RunnerResult<T>> {
    return new Promise((done) => {
      let resolving = false;
      const command: FakeCommand = {
        name,
        deviceId,
        target,
        payload,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        done: false,
        resolve: (result) => {
          if (command.done || resolving) return;
          resolving = true;
          // A file's answer is worked out when it is given, not when the command came: what the test
          // changed in between shows.
          const finish = (answer: RunnerResult<unknown>) => {
            command.done = true;
            command.result = answer;
            effect?.(answer);
            done(answer as RunnerResult<T>);
          };
          const answer = result ?? (typeof fallback === 'function' ? fallback() : fallback);
          if (answer instanceof Promise) void answer.then(finish);
          else finish(answer);
        },
      };
      this.commands.push(command);
      const index = this.seen.get(name) ?? 0;
      this.seen.set(name, index + 1);
      this.before?.(command);
      const forced = this.nth.get(`${name}:${index}`);
      const queued = this.queued.get(name);
      if (forced) command.resolve(forced);
      else if (queued?.length) command.resolve(queued.shift());
      else if (!this.held.has(name)) command.resolve();
    });
  }
}

/** A file of a device's attachment root, as the device holds it. */
export interface DeviceAttachment {
  path: string;
  size: number;
  sha256: string;
  bytes: Uint8Array;
}

interface DevicePlainFile {
  /** undefined: a directory. */
  bytes: Uint8Array | undefined;
  modifiedAt: string;
}

const attachmentKey = (deviceId: string, ref: Pick<DeviceFileRef, 'scope' | 'itemId' | 'name'>) =>
  `${deviceId}/${ref.scope}/${ref.itemId}/${ref.name}`;

/** The modification time one second after the given one (a file's change shows in it). */
const bumped = (from: string | undefined): string =>
  new Date((from ? Date.parse(from) : Date.parse('2026-12-01T00:00:00.000Z')) + 1000).toISOString();

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** The sha256 of bytes, lower-case hex (what the protocol's hash is). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface DeviceSession {
  alive: boolean;
  agent?: LocalCommandPayload<'session.start'>['agent'];
  log: SessionEvent[];
  acked: number;
  nextSeq: number;
}

/** One Dispatcher: its log of each session's events, what the server has acknowledged, whether it is connected. */
export class FakeDevice {
  readonly sessions = new Map<string, DeviceSession>();
  connected = false;
  /** Going away (a graceful exit): starts and inputs are refused with shutting_down until it connects again. */
  shuttingDown = false;
  /** Claude is paused on it, as the Dispatcher's own guard sees it: Claude's starts and inputs are refused. */
  halted = false;
  server?: Sessions;
  private clock = Date.parse('2026-12-01T00:00:00.000Z');

  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }

  /** A started process: it is alive and numbers its events from firstSeq. */
  opened(sessionId: string, firstSeq: number, agent?: DeviceSession['agent']): void {
    const session = this.session(sessionId);
    session.alive = true;
    session.nextSeq = Math.max(session.nextSeq, firstSeq);
    if (agent) session.agent = agent;
  }

  /** What the Dispatcher says to a start or an input of this agent before running it. */
  refusal(agent: DeviceSession['agent']): RunnerResult<never> | undefined {
    if (this.shuttingDown) return fail('shutting_down');
    if (this.halted && agent === 'claude') return fail('claude_halted');
    return undefined;
  }

  session(sessionId: string): DeviceSession {
    let session = this.sessions.get(sessionId);
    if (!session) {
      session = { alive: false, log: [], acked: 0, nextSeq: 1 };
      this.sessions.set(sessionId, session);
    }
    return session;
  }

  /** The Dispatcher exits gracefully: each live process ends as shutdown, reported at once; then it disconnects. */
  shutdown(): void {
    this.shuttingDown = true;
    for (const [id, session] of this.sessions) if (session.alive) this.emit(id, endedAs('shutdown'));
    this.disconnect();
  }

  /** The Dispatcher dies: nothing is reported now; its next run finds the processes gone and logs them lost. */
  crash(): void {
    this.disconnect();
    const live = [...this.sessions].filter(([, session]) => session.alive).map(([id]) => id);
    for (const id of live) this.emit(id, endedAs('lost'));
  }

  /** One session's process exits with an error, or is killed. */
  fail(sessionId: string, exitCode = 137): SessionEvent {
    return this.emit(sessionId, endedAs('failed', exitCode));
  }

  /** Claude is paused here: the Dispatcher stops its Claude processes (halted) and refuses their starts and inputs. */
  halt(): void {
    this.halted = true;
    for (const [id, session] of this.sessions)
      if (session.alive && session.agent === 'claude') this.emit(id, endedAs('halted'));
  }

  /** The pause is lifted. */
  unhalt(): void {
    this.halted = false;
  }

  /** Connects to the server: hello, welcome, ready; then resends what it has not had acknowledged, unless told not to. */
  connect(server: Sessions, options: { replay?: boolean } = {}): WelcomeSession[] {
    this.server = server;
    this.connected = true;
    this.shuttingDown = false;
    const hello: SessionsHello = {
      dispatcher: { id: this.id },
      sessions: [...this.sessions].map(([sessionId, session]) => ({
        sessionId,
        alive: session.alive,
        lastSeq: session.log.at(-1)?.seq ?? 0,
      })),
    };
    const welcome = server.reconcile(hello);
    for (const { sessionId, ackedSeq } of welcome) this.session(sessionId).acked = ackedSeq;
    server.deviceReady(this.id);
    if (options.replay !== false) this.replay();
    return welcome;
  }

  disconnect(): void {
    this.connected = false;
  }

  /** Resends the events after the acknowledged ones: all of them, or the next `count` of one session. */
  replay(sessionId?: string, count = Infinity): void {
    for (const [id, session] of this.sessions) {
      if (sessionId !== undefined && id !== sessionId) continue;
      for (const event of session.log.filter((entry) => entry.seq > session.acked).slice(0, count)) this.deliver(event);
    }
  }

  /** The process's event: numbered, logged, sent when connected. */
  emit(sessionId: string, native: NativeEvent): SessionEvent {
    const session = this.session(sessionId);
    this.clock += 1;
    const event = {
      kind: 'event',
      sessionId,
      seq: session.nextSeq++,
      name: native.name,
      ts: new Date(this.clock).toISOString(),
      payload: native.payload,
    } as SessionEvent;
    session.log.push(event);
    if (native.name === 'session.ended') session.alive = false;
    if (this.connected) this.deliver(event);
    return event;
  }

  emitAll(sessionId: string, natives: NativeEvent[]): SessionEvent[] {
    return natives.map((native) => this.emit(sessionId, native));
  }

  /** Sends one event of the log to the server again (as a reconnect would). */
  deliver(event: SessionEvent): void {
    if (!this.server) return;
    const session = this.session(event.sessionId);
    session.acked = Math.max(session.acked, this.server.handleEvent(this.id, event));
  }
}

/** A protocol event before the device numbers it. */
export interface NativeEvent {
  name: SessionEvent['name'];
  payload: Record<string, unknown>;
}

const message = (body: Record<string, unknown>): NativeEvent => ({
  name: 'session.message',
  payload: { message: body },
});

const endedAs = (reason: SessionEndReason, exitCode?: number): NativeEvent => ({
  name: 'session.ended',
  payload: { reason, ...(exitCode !== undefined ? { exitCode } : {}) },
});

export interface ClaudeTurn {
  /** The inputs' ids (session.send inputId): their lifecycle and echo come first. */
  inputs?: string[];
  /** Whether the result lists the inputs (user_message_uuids); default: when there are inputs. */
  listInputs?: boolean;
  /** Text before the tools. */
  talk?: string[];
  tools?: { id: string; name: string; input?: Record<string, unknown>; result?: string }[];
  /** The tasks still running when the turn ends. */
  background?: number;
  /** The last text, and the result's. */
  reply?: string;
  end?: 'completed' | 'error' | 'interrupted' | 'usage_limit';
  errorText?: string;
}

/** claude's native messages (kb/docs/claude-code-behavior.md), as the Dispatcher relays them. */
export const claude = {
  started(
    options: {
      agentSessionId?: string;
      cwd?: string;
      effort?: string;
      mcpServers?: { name: string; status: string }[];
    } = {},
  ): NativeEvent {
    return {
      name: 'session.started',
      payload: {
        agentSessionId: options.agentSessionId ?? 'claude-session',
        cwd: options.cwd ?? '/tmp/work',
        model: 'claude-opus-5-5',
        ...(options.effort ? { effort: options.effort } : {}),
        ...(options.mcpServers ? { mcpServers: options.mcpServers } : {}),
      },
    };
  },
  /** The input was taken: its lifecycle and its echo. */
  taken(inputId: string, text = 'input'): NativeEvent[] {
    return [
      message({ type: 'command_lifecycle', state: 'queued', command_uuid: inputId }),
      message({
        type: 'user',
        uuid: inputId,
        isReplay: true,
        parent_tool_use_id: null,
        message: { role: 'user', content: text },
      }),
    ];
  },
  text(text: string): NativeEvent {
    return message({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text }] },
    });
  },
  toolCall(id: string, name: string, input: Record<string, unknown> = {}): NativeEvent {
    return message({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
    });
  },
  toolResult(id: string, result: string): NativeEvent {
    return message({
      type: 'user',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result }] },
    });
  },
  background(count: number): NativeEvent {
    return message({
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks: Array.from({ length: count }, (_, at) => ({ task_id: `task-${at + 1}`, description: `task ${at + 1}` })),
    });
  },
  result(
    options: { inputs?: string[]; reply?: string; end?: ClaudeTurn['end']; errorText?: string } = {},
  ): NativeEvent {
    const end = options.end ?? 'completed';
    const listed = options.inputs ? { user_message_uuids: options.inputs } : {};
    if (end === 'interrupted')
      return message({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: [], ...listed });
    if (end === 'error' || end === 'usage_limit') {
      const text =
        options.errorText ?? (end === 'usage_limit' ? "You've hit your limit · resets 3pm" : 'API Error: 500');
      return message({ type: 'result', subtype: 'success', is_error: true, result: text, ...listed });
    }
    return message({ type: 'result', subtype: 'success', is_error: false, result: options.reply ?? '', ...listed });
  },
  /** A whole turn, from the inputs being taken to its result. */
  turn(turn: ClaudeTurn = {}): NativeEvent[] {
    const inputs = turn.inputs ?? [];
    return [
      ...inputs.flatMap((id) => claude.taken(id)),
      ...(turn.talk ?? []).map((text) => claude.text(text)),
      ...(turn.tools ?? []).flatMap((tool) => [
        claude.toolCall(tool.id, tool.name, tool.input),
        ...(tool.result !== undefined ? [claude.toolResult(tool.id, tool.result)] : []),
      ]),
      ...(turn.background !== undefined ? [claude.background(turn.background)] : []),
      ...(turn.reply !== undefined ? [claude.text(turn.reply)] : []),
      claude.result({
        ...((turn.listInputs ?? inputs.length > 0) ? { inputs } : {}),
        ...(turn.reply !== undefined ? { reply: turn.reply } : {}),
        ...(turn.end ? { end: turn.end } : {}),
        ...(turn.errorText !== undefined ? { errorText: turn.errorText } : {}),
      }),
    ];
  },
  /** A usage observation (kb/docs/claude-code-behavior.md L1): rejected with its reset time, or allowed. */
  rateLimit(resetsAt: Date | null, status = 'rejected', window = 'five_hour'): NativeEvent {
    return message({
      type: 'rate_limit_event',
      rate_limit_info: {
        status,
        rateLimitType: window,
        ...(resetsAt ? { resetsAt: Math.floor(resetsAt.getTime() / 1000) } : {}),
      },
    });
  },
  /** The empty turn of claude's own for a background task that ended (claude-code-behavior.md D7, L2): no turn. */
  emptyResult(): NativeEvent {
    const origin = { kind: 'task-notification' };
    return message({ type: 'result', subtype: 'success', is_error: false, result: '', num_turns: 0, origin });
  },
  ended(reason: SessionEndReason, options: { exitCode?: number | null; message?: string } = {}): NativeEvent {
    return {
      name: 'session.ended',
      payload: {
        reason,
        ...(options.exitCode !== undefined ? { exitCode: options.exitCode } : {}),
        ...(options.message ? { error: { message: options.message } } : {}),
      },
    };
  },
  request(requestId: string, name = 'AskUserQuestion', input: Record<string, unknown> = {}): NativeEvent {
    return { name: 'session.request', payload: { requestId, name, input } };
  },
};

export interface CodexTurn {
  thread?: string;
  turnId?: string;
  commentary?: string;
  tools?: { id: string; command: string; output?: string }[];
  reply?: string;
  /** Mark the reply final_answer (default true). */
  phase?: boolean;
  end?: 'completed' | 'interrupted' | 'failed';
  errorText?: string;
}

const codexNote = (method: string, params: Record<string, unknown>): NativeEvent => message({ method, params });

/** Codex's app-server notifications, as the Dispatcher relays them. */
export const codex = {
  started(options: { thread?: string; cwd?: string; effort?: string } = {}): NativeEvent {
    return {
      name: 'session.started',
      payload: {
        agentSessionId: options.thread ?? 'codex-thread',
        cwd: options.cwd ?? '/tmp/work',
        model: 'gpt-5.5',
        ...(options.effort ? { effort: options.effort } : {}),
      },
    };
  },
  turnStarted(thread = 'codex-thread', turnId = 'turn-1'): NativeEvent {
    return codexNote('turn/started', {
      threadId: thread,
      turn: { id: turnId, items: [], status: 'inProgress', error: null },
    });
  },
  agentMessage(text: string, phase: string | undefined, thread = 'codex-thread'): NativeEvent {
    return codexNote('item/completed', {
      threadId: thread,
      item: { type: 'agentMessage', id: `msg-${text.length}-${phase ?? 'none'}`, text, ...(phase ? { phase } : {}) },
    });
  },
  turnCompleted(
    thread = 'codex-thread',
    turnId = 'turn-1',
    status: CodexTurn['end'] = 'completed',
    errorText?: string,
  ): NativeEvent {
    return codexNote('turn/completed', {
      threadId: thread,
      turn: { id: turnId, items: [], status, error: errorText ? { message: errorText } : null },
    });
  },
  turn(turn: CodexTurn = {}): NativeEvent[] {
    const thread = turn.thread ?? 'codex-thread';
    const turnId = turn.turnId ?? 'turn-1';
    const phase = turn.phase ?? true;
    return [
      codex.turnStarted(thread, turnId),
      ...(turn.commentary !== undefined
        ? [codex.agentMessage(turn.commentary, phase ? 'commentary' : undefined, thread)]
        : []),
      ...(turn.tools ?? []).flatMap((tool) => [
        codexNote('item/started', {
          threadId: thread,
          turnId,
          item: { type: 'commandExecution', id: tool.id, command: tool.command, status: 'inProgress' },
        }),
        codexNote('item/completed', {
          threadId: thread,
          turnId,
          item: {
            type: 'commandExecution',
            id: tool.id,
            command: tool.command,
            status: 'completed',
            aggregatedOutput: tool.output ?? '',
          },
        }),
      ]),
      ...(turn.reply !== undefined ? [codex.agentMessage(turn.reply, phase ? 'final_answer' : undefined, thread)] : []),
      codex.turnCompleted(thread, turnId, turn.end ?? 'completed', turn.errorText),
    ];
  },
};

/**
 * The server restarts: the old Sessions is closed (results of its commands still out are dropped),
 * the devices lose their connection, a new one is made on the same database and tidies up. Connect
 * the devices again with FakeDevice.connect.
 */
export function restart(old: Sessions, host: SessionsHost): Sessions {
  old.close();
  if (host.runner instanceof FakeRunner) for (const device of host.runner.devices.values()) device.disconnect();
  const fresh = createSessions(host);
  fresh.recoverAfterRestart();
  return fresh;
}

/** A handler called twice with each event, as a delivery repeated after a restart would: the second consume says no. */
export function twice(handler: (event: SessionsEvent) => void): (event: SessionsEvent) => void {
  return (event) => {
    handler(event);
    handler(event);
  };
}

// The fake device on which the sessions run (sessions-on-device.md step 6).
export * from './device/testing.ts';

export type { ContinuationRow } from './continuation.ts';
