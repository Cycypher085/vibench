// A host for the package like packages/sessions/test/support/host.ts rig(), but on a database and with a
// runner given from outside: the fake runner (the gateway's stand-in) or the local runner (Q3).
import type { JsonObject } from '../../../../packages/protocol/src/index.ts';
import {
  createSessions,
  type SessionRunner,
  type Sessions,
  type SessionsEvent,
  type SessionsHost,
} from '../../../../packages/sessions/src/index.ts';
import type { OpenedDb } from './db.ts';

export const DEVICE = 'mac';
export const OWNER = 'u';

export class Clock {
  at = Date.parse('2026-12-01T10:00:00.000Z');
  now = () => new Date(this.at);
  advance(ms: number): void {
    this.at += ms;
  }
}

export interface Hosted {
  db: OpenedDb;
  clock: Clock;
  host: SessionsHost;
  sessions: Sessions;
  taken: SessionsEvent[];
  declined: { agent: string; requestId: string }[];
  errors: string[];
  settle(): Promise<void>;
  tick(ms?: number): Promise<void>;
}

export function hostOn(db: OpenedDb, runner: SessionRunner, overrides: Partial<SessionsHost> = {}): Hosted {
  const clock = new Clock();
  let ids = 0;
  let uuids = 0;
  const declined: Hosted['declined'] = [];
  const errors: string[] = [];
  const host: SessionsHost = {
    db: db.db,
    now: clock.now,
    newId: () => `as_${++ids}`,
    newUuid: () => `00000000-0000-4000-8000-${String(++uuids).padStart(12, '0')}`,
    secret: 'test-secret',
    runner,
    serverUrl: () => 'http://127.0.0.1:4620',
    claudeBlocked: () => false,
    random: () => 0.5,
    autoResume: true,
    idleTimeoutMs: 0,
    offlineGraceMs: 30_000,
    recordQuota: () => {},
    declineRequest: (agent, request): JsonObject => {
      declined.push({ agent, requestId: request.requestId });
      return { behavior: 'deny', message: 'not here' };
    },
    codexDeclined: () => 'declined',
    log: {
      info: () => {},
      warn: (message, fields) => errors.push(`warn ${message} ${JSON.stringify(fields ?? {})}`),
      error: (message, fields) => errors.push(`error ${message} ${JSON.stringify(fields ?? {})}`),
    },
    ...overrides,
  };
  const sessions = createSessions(host);
  const taken: SessionsEvent[] = [];
  sessions.onEvent(OWNER, (event) => {
    db.db.transaction((tx) => {
      if (sessions.consume(tx, event.id)) taken.push(event);
    });
  });
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  return {
    db,
    clock,
    host,
    sessions,
    taken,
    declined,
    errors,
    settle,
    async tick(ms = 0) {
      clock.advance(ms);
      sessions.tick();
      await settle();
    },
  };
}
