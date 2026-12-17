import type { JsonObject } from '@vibench/protocol';
import { createSessions, type Sessions, type SessionsEvent, type SessionsHost } from '../../src/index.ts';
import { FakeRunner, restart } from '../../src/testing.ts';
import { deviceDb, type TestDb } from './db.ts';

// One package on an in-memory device store (its triggers too, sessions-on-device.md「数据变动」), with a fake clock, a fake runner and a device "mac" that is
// connected. The user "u" takes every event: it consumes it in its own transaction and keeps it.

export const DEVICE = 'mac';
export const OWNER = 'u';

export class Clock {
  at = Date.parse('2026-12-01T10:00:00.000Z');
  now = () => new Date(this.at);
  advance(ms: number): void {
    this.at += ms;
  }
}

export interface Rig extends TestDb {
  clock: Clock;
  runner: FakeRunner;
  host: SessionsHost;
  sessions: Sessions;
  /** Events the user took, in order. */
  taken: SessionsEvent[];
  declined: { agent: string; requestId: string }[];
  /** Restart the server: close, make a new one on the same database, take events again; the device reconnects unless told not to. */
  restart(options?: { connect?: boolean }): Sessions;
  /** Lets the microtasks and the runner's answers run. */
  settle(): Promise<void>;
  tick(ms?: number): Promise<void>;
}

export interface RigOptions {
  /** Default: the fake device's own pause (FakeDevice.halt). */
  claudeBlocked?: (deviceId: string) => boolean;
  serverUrl?: string | null;
  autoResume?: boolean;
  idleTimeoutMs?: number;
  offlineGraceMs?: number;
  random?: () => number;
  /** Another store to run on (a migrated one); default a new one made from the schema. */
  store?: TestDb;
}

/** The words of a session that sends on its own (autoInput). */
export const AUTO = {
  resume: { text: 'go on', textWithLost: 'go on; {count} background tasks were lost', origin: 'router' },
  continue: { text: 'continue', origin: 'router' },
};

export async function rig(options: RigOptions = {}): Promise<Rig> {
  const testDb = options.store ?? (await deviceDb());
  const clock = new Clock();
  const runner = new FakeRunner();
  let ids = 0;
  let uuids = 0;
  const declined: Rig['declined'] = [];
  const host: SessionsHost = {
    db: testDb.db,
    now: clock.now,
    newId: () => `as_${++ids}`,
    newUuid: () => `00000000-0000-4000-8000-${String(++uuids).padStart(12, '0')}`,
    secret: 'test-secret',
    runner,
    serverUrl: () => (options.serverUrl === null ? undefined : (options.serverUrl ?? 'http://127.0.0.1:4620')),
    claudeBlocked: options.claudeBlocked ?? ((deviceId) => runner.device(deviceId).halted),
    random: options.random ?? (() => 0.5),
    autoResume: () => options.autoResume ?? true,
    idleTimeoutMs: () => options.idleTimeoutMs ?? 0,
    offlineGraceMs: options.offlineGraceMs ?? 30_000,
    recordQuota: () => {},
    declineRequest: (agent, request): JsonObject => {
      declined.push({ agent, requestId: request.requestId });
      return { behavior: 'deny', message: 'not here' };
    },
    codexDeclined: () => 'declined',
  };
  const taken: SessionsEvent[] = [];
  const listen = (sessions: Sessions) =>
    sessions.onEvent(OWNER, (event) => {
      testDb.db.transaction((tx) => {
        if (sessions.consume(tx, event.id)) taken.push(event);
      });
    });
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const self: Rig = {
    ...testDb,
    clock,
    runner,
    host,
    sessions: createSessions(host),
    taken,
    declined,
    restart(restartOptions = {}) {
      self.sessions = restart(self.sessions, host);
      listen(self.sessions);
      if (restartOptions.connect !== false) runner.device(DEVICE).connect(self.sessions);
      return self.sessions;
    },
    settle,
    async tick(ms = 0) {
      clock.advance(ms);
      self.sessions.tick();
      await settle();
    },
  };
  listen(self.sessions);
  runner.device(DEVICE).connect(self.sessions);
  return self;
}

/** Opens a session in its own transaction. */
export function openSession(r: Rig, options: Partial<Parameters<Sessions['open']>[1]> = {}): string {
  return r.db.transaction((tx) =>
    r.sessions.open(tx, { owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude', ...options }),
  );
}

export function sendInput(r: Rig, sessionId: string, text: string, origin?: string): string {
  return r.db.transaction((tx) => r.sessions.send(tx, sessionId, text, origin ? { origin } : {}));
}

/** The timeline's entry of an input, by the input's id. */
export function inputItem(r: Rig, sessionId: string, inputId: string): Record<string, unknown> | undefined {
  const item = r.sessions.input(sessionId, inputId)?.item;
  return item == null ? undefined : r.sessions.item(sessionId, item);
}

export const kinds = (events: SessionsEvent[]) => events.map((event) => event.kind);
