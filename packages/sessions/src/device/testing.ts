// The fake device of @vibench/sessions/testing (sessions-on-device.md「新模块」, step 6): the real device sync,
// the package and a FakeRunner on a database the caller gives and a link in memory that can break and lose
// answers. The proxy's parity tests and the server's tests share it. Exported through src/testing.ts.

import type {
  CommandPayload,
  Hello,
  JsonObject,
  SessionsDownMessage,
  SessionsUpMessage,
  Welcome,
} from '@vibench/protocol';
import type { SessionsDb, SessionsHost, SessionsLog } from '../host.ts';
import type { RunnerResult } from '../runner.ts';
import { createSessions, type Sessions } from '../sessions.ts';
import { FakeRunner } from '../testing.ts';
import { markBoot } from './boot.ts';
import { attachLocal } from './local.ts';
import { createDeviceSync, type DeviceCommandName, type DeviceSync } from './sync.ts';

/** The server's end of the link, as the fake device sees it (the proxy's onHello and onFrame, or a script). */
export interface SessionsServerEnd {
  /** The hello's two parts about the sessions; the welcome's. */
  hello(deviceId: string, hello: Pick<Hello, 'sessionsStore' | 'sync'>): Pick<Welcome, 'sync' | 'sessionsConfig'>;
  /** A frame of the device; reply answers on the same connection. */
  frame(deviceId: string, frame: SessionsUpMessage, reply: (message: SessionsDownMessage) => void): void;
}

export interface FakeSessionsDeviceOptions {
  /** The device's store: the package's tables, the device's own and the triggers. */
  db: SessionsDb;
  deviceId: string;
  now(): Date;
  newUuid(): string;
  /** Default: the fake runner's own pause (FakeDevice.halt). */
  claudeBlocked?: (deviceId: string) => boolean;
  offlineGraceMs?: number;
  random?: () => number;
  log?: SessionsLog;
  /** The host's and the sync's onFailure (SessionsHost.onFailure). */
  onFailure?: (error: unknown) => void;
}

/**
 * One Dispatcher's half of the sessions: started on the store (markBoot, then the local device's entry),
 * connected to a server end through a link of microtasks, in order. dropUp and dropDown lose a frame or an
 * answer on the way; disconnect loses whatever is still on it. A restart is a new FakeSessionsDevice on the
 * same store (close the old one first): the processes died with the old one.
 */
export class FakeSessionsDevice {
  readonly id: string;
  readonly runner = new FakeRunner();
  readonly sessions: Sessions;
  readonly sync: DeviceSync;
  /** Every frame the device sent, on every connection, lost or not. */
  readonly sent: SessionsUpMessage[] = [];
  /** A frame this says true of is lost on its way to the server. */
  dropUp?: (frame: SessionsUpMessage) => boolean;
  /** A message this says true of is lost on its way to the device. */
  dropDown?: (message: SessionsDownMessage) => boolean;
  private server: SessionsServerEnd | undefined;
  /** Bumped by each connect and disconnect: what was on the link before is lost. */
  private connection = 0;

  constructor(options: FakeSessionsDeviceOptions) {
    this.id = options.deviceId;
    markBoot(options.db);
    this.sync = createDeviceSync({
      db: options.db,
      deviceId: options.deviceId,
      link: { send: (frame) => this.up(frame) },
      now: options.now,
      newUuid: options.newUuid,
      ...(options.log ? { log: options.log } : {}),
      ...(options.onFailure ? { onFailure: options.onFailure } : {}),
    });
    const host: SessionsHost = {
      ...this.sync.host,
      db: options.db,
      now: options.now,
      newId: () => `as_${options.newUuid()}`,
      newUuid: options.newUuid,
      runner: this.runner,
      claudeBlocked: options.claudeBlocked ?? ((deviceId) => this.runner.device(deviceId).halted),
      ...(options.offlineGraceMs !== undefined ? { offlineGraceMs: options.offlineGraceMs } : {}),
      ...(options.random ? { random: options.random } : {}),
      ...(options.log ? { log: options.log } : {}),
      ...(options.onFailure ? { onFailure: options.onFailure } : {}),
    };
    this.sessions = createSessions(host);
    this.sync.attach(this.sessions);
    // The processes are on this device: their events go to the package here, which can always reach them.
    const processes = this.runner.device(this.id);
    processes.server = this.sessions;
    processes.connected = true;
    attachLocal(this.sessions, this.id);
  }

  get connected(): boolean {
    return this.server !== undefined;
  }

  /** hello, welcome: the sync goes over it and pushes; returns the welcome. */
  connect(server: SessionsServerEnd): Pick<Welcome, 'sync' | 'sessionsConfig'> {
    this.disconnect();
    this.server = server;
    const welcome = server.hello(this.id, this.sync.hello());
    this.sync.welcome(welcome);
    return welcome;
  }

  disconnect(): void {
    this.connection++;
    this.server = undefined;
    this.sync.disconnect();
  }

  /** A command of the server, answered at once (the link of commands is the test's). */
  command<Name extends DeviceCommandName>(name: Name, payload: CommandPayload<Name>): RunnerResult<JsonObject> {
    return this.sync.execute(name, payload);
  }

  tick(at?: Date): void {
    this.sync.tick(at);
    this.sessions.tick(at);
  }

  close(): void {
    this.disconnect();
    this.sync.close();
    this.sessions.close();
  }

  private up(frame: SessionsUpMessage): void {
    this.sent.push(frame);
    const server = this.server;
    if (!server || this.dropUp?.(frame)) return;
    const connection = this.connection;
    queueMicrotask(() => {
      if (connection !== this.connection) return;
      server.frame(this.id, frame, (message) => this.down(message, connection));
    });
  }

  private down(message: SessionsDownMessage, connection: number): void {
    queueMicrotask(() => {
      if (connection !== this.connection || this.dropDown?.(message)) return;
      this.sync.receive(message);
    });
  }
}
