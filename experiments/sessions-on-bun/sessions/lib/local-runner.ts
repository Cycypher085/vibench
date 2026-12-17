// The local runner (E1): a SessionRunner that calls the Dispatcher's SessionManager in this process, no
// gateway, no protocol frames, no WebSocket. Each method calls the manager's method of the same name and
// turns a thrown error into a RunnerResult, as apps/server/src/domain/agent-sessions.ts runnerOf does for
// the gateway's outcome. The EventLog (no disk) hands each event to sessions.handleEvent and acknowledges
// the seq it returns at once.
//
// For Q3 the result of send and interrupt can be held back (the command has run, its answer has not "come
// back" yet), so a recording's receipts land where they were recorded, as FakeRunner.hold does.
import {
  PROTOCOL_VERSION,
  type CommandPayload,
  type Hello,
  type JsonObject,
  type SessionEvent,
} from '../../../../packages/protocol/src/index.ts';
import type { GitStatus, RunnerResult, SessionRunner, Sessions } from '../../../../packages/sessions/src/index.ts';
import type { AgentDriver } from '../../../../apps/dispatcher/src/agents/interface.ts';
import { DriverRegistry } from '../../../../apps/dispatcher/src/agents/registry.ts';
import { projectStatus } from '../../../../apps/dispatcher/src/commands/project.ts';
import { EventLog } from '../../../../apps/dispatcher/src/event-log.ts';
import { createLogger } from '../../../../apps/dispatcher/src/log.ts';
import { SessionManager, type SessionPlace } from '../../../../apps/dispatcher/src/session-manager.ts';

type Held = 'send' | 'interrupt';
export type Delivery = 'sync' | 'microtask' | 'macrotask';

export interface LocalCommand {
  name: 'start' | 'send' | 'interrupt' | 'stop' | 'answer' | 'gitStatus';
  target: string;
  payload: unknown;
  result?: RunnerResult<unknown>;
  release?: () => void;
  released?: boolean;
}

export class LocalRunner implements SessionRunner {
  readonly events = new EventLog();
  readonly manager: SessionManager;
  readonly commands: LocalCommand[] = [];
  private readonly held = new Set<Held>();
  /** Events the log handed over, with the seq handleEvent returned. */
  readonly delivered: { sessionId: string; seq: number; name: string; acked: number }[] = [];
  readonly deviceId: string;
  readonly deliver: Delivery;
  private readonly startPayload: (payload: CommandPayload<'session.start'>) => CommandPayload<'session.start'>;

  constructor(
    deviceId: string,
    drivers: AgentDriver[],
    options: {
      logLevel?: 'error' | 'info';
      place?: SessionPlace;
      /** What the Dispatcher adds to a start before the manager sees it (dispatcher.ts: sessionEnvironment). */
      startPayload?: (payload: CommandPayload<'session.start'>) => CommandPayload<'session.start'>;
      /** How events reach the package (default: LOCAL_DELIVER, else sync). */
      deliver?: Delivery;
    } = {},
  ) {
    this.deviceId = deviceId;
    this.startPayload = options.startPayload ?? ((payload) => payload);
    this.deliver = options.deliver ?? ((process.env.LOCAL_DELIVER as Delivery | undefined) || 'sync');
    this.manager = new SessionManager(
      new DriverRegistry(drivers),
      this.events,
      createLogger(options.logLevel ?? 'error'),
      undefined,
      undefined,
      undefined,
      undefined,
      options.place,
    );
  }

  /** What the server does with a dispatcher that connects (runtime.ts): reconcile the hello, welcome, ready. */
  attach(sessions: Sessions): void {
    const hello = {
      kind: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      claudeGuard: { state: 'clear', reason: '', changedAt: new Date().toISOString() },
      dispatcher: { id: this.deviceId, name: this.deviceId, version: 'local', os: 'darwin', arch: 'arm64' },
      sessions: this.events.helloSessions(),
    } as Hello;
    const welcome = sessions.reconcile(hello);
    const handle = (event: SessionEvent) => {
      const acked = sessions.handleEvent(this.deviceId, event);
      this.delivered.push({ sessionId: event.sessionId, seq: event.seq, name: event.name, acked });
      this.events.ack(event.sessionId, acked);
    };
    // sync: handleEvent inside the driver's emit (what a plain direct call does). microtask / macrotask:
    // events queue in order and are handed over after the current job / on the next turn of the event
    // loop, as a hop over the network would (Q3's race, see q3-race.test.ts).
    const queue: SessionEvent[] = [];
    let scheduled = false;
    const drain = () => {
      scheduled = false;
      for (let event = queue.shift(); event; event = queue.shift()) handle(event);
    };
    this.events.online((event) => {
      if (this.deliver === 'sync') return handle(event);
      queue.push(event);
      if (scheduled) return;
      scheduled = true;
      if (this.deliver === 'microtask') queueMicrotask(drain);
      else setImmediate(drain);
    }, welcome);
    sessions.deviceReady(this.deviceId);
  }

  hold(name: Held): void {
    this.held.add(name);
  }

  pending(name: Held): LocalCommand[] {
    return this.commands.filter((command) => command.name === name && command.release && !command.released);
  }

  inputId(sessionId: string, text: string): string {
    const send = this.commands.find(
      (command) =>
        command.name === 'send' &&
        command.target === sessionId &&
        (command.payload as CommandPayload<'session.send'>).text === text,
    );
    const id = (send?.payload as CommandPayload<'session.send'> | undefined)?.inputId;
    if (!id) throw new Error(`no input "${text}" was sent to ${sessionId}`);
    return id;
  }

  order(sessionId: string): string[] {
    return this.commands
      .filter((command) => command.target === sessionId && command.name !== 'gitStatus')
      .map((command) =>
        command.name === 'send' ? `send:${(command.payload as CommandPayload<'session.send'>).text}` : command.name,
      );
  }

  start(_deviceId: string, payload: CommandPayload<'session.start'>): Promise<RunnerResult> {
    return this.run('start', payload.sessionId, payload, () => this.manager.start(this.startPayload(payload)));
  }

  send(_deviceId: string, payload: CommandPayload<'session.send'>): Promise<RunnerResult> {
    return this.run('send', payload.sessionId, payload, () => this.manager.send(payload));
  }

  interrupt(_deviceId: string, sessionId: string): Promise<RunnerResult> {
    return this.run('interrupt', sessionId, { sessionId }, () => this.manager.interrupt({ sessionId }));
  }

  stop(_deviceId: string, sessionId: string): Promise<RunnerResult> {
    return this.run('stop', sessionId, { sessionId }, () => this.manager.stop({ sessionId }));
  }

  answer(_deviceId: string, sessionId: string, requestId: string, response: JsonObject): Promise<RunnerResult> {
    return this.run('answer', sessionId, { sessionId, requestId, response }, () =>
      this.manager.answer({ sessionId, requestId, response }),
    );
  }

  async gitStatus(_deviceId: string, path: string): Promise<RunnerResult<GitStatus>> {
    const command: LocalCommand = { name: 'gitStatus', target: path, payload: { path } };
    this.commands.push(command);
    try {
      const { currentBranch, head, dirty } = await projectStatus({ path });
      command.result = { ok: true, value: { currentBranch, head, dirty } };
    } catch (error) {
      command.result = { ok: false, error: errorOf(error) };
    }
    return command.result as RunnerResult<GitStatus>;
  }

  online(): boolean {
    return true;
  }

  private async run(
    name: LocalCommand['name'],
    target: string,
    payload: unknown,
    call: () => Promise<void>,
  ): Promise<RunnerResult> {
    const command: LocalCommand = { name, target, payload };
    this.commands.push(command);
    let result: RunnerResult;
    try {
      await call();
      result = { ok: true, value: undefined };
    } catch (error) {
      result = { ok: false, error: errorOf(error) };
    }
    command.result = result;
    if ((name === 'send' || name === 'interrupt') && this.held.has(name)) {
      await new Promise<void>((resolve) => {
        command.release = () => {
          command.released = true;
          resolve();
        };
      });
    }
    return result;
  }
}

/** A CommandError's code and message; anything else is internal_error, as the Dispatcher answers it. */
function errorOf(error: unknown): { code: string; message: string; detail?: string } {
  const { code, message, detail } = error as { code?: unknown; message?: unknown; detail?: unknown };
  if (typeof code === 'string' && typeof message === 'string')
    return { code, message, ...(typeof detail === 'string' ? { detail } : {}) };
  return { code: 'internal_error', message: String(error) };
}
