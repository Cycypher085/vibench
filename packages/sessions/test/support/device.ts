import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import type { CommandPayload, SessionsUpMessage } from '@vibench/protocol';
import type { SessionsDb, SessionsLog } from '../../src/host.ts';
import { asItems, asSessions } from '../../src/schema.ts';
import { asSync } from '../../src/device/schema.ts';
import { claude, FakeSessionsDevice, type NativeEvent } from '../../src/testing.ts';
import { deviceDb, type TestDb } from './db.ts';
import { Clock } from './host.ts';
import { ScriptedServer } from './replica-server.ts';

// A device on its store, the scripted server and a clock, for the device sync's tests (sessions-on-device.md
// step 6). The device's store can be copied as it is (a store that goes back in time is a copy of an earlier
// one) and the device restarted on any store.

export const DEVICE = 'mac';
const OWNER = 'u';

export interface World {
  clock: Clock;
  server: ScriptedServer;
  store: TestDb;
  device: FakeSessionsDevice;
  uuid(): string;
  /** A new Dispatcher on this store (or another): the old one is closed, its processes are gone. */
  restart(store?: TestDb, options?: { claudeBlocked?: (deviceId: string) => boolean }): FakeSessionsDevice;
  connect(): void;
  settle(): Promise<void>;
  /** The clock goes on; the device's tick. */
  tick(ms?: number): Promise<void>;
  /** The process of a session on the device reports these. */
  emit(sessionId: string, events: NativeEvent[]): void;
  /** A copy of the store as it is now. */
  copy(): TestDb;
}

const dirs: string[] = [];

/** Removes the copies of stores made so far (each test file's afterAll). */
export function removeCopies(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export async function world(
  options: {
    claudeBlocked?: (deviceId: string) => boolean;
    /** The host's onFailure (the package and the sync). */
    onFailure?: (error: unknown) => void;
    log?: SessionsLog;
  } = {},
): Promise<World> {
  const clock = new Clock();
  const server = await ScriptedServer.create();
  let uuids = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++uuids).padStart(12, '0')}`;
  const make = (store: TestDb, blocked = options.claudeBlocked) =>
    new FakeSessionsDevice({
      db: store.db,
      deviceId: DEVICE,
      now: clock.now,
      newUuid: uuid,
      ...(blocked ? { claudeBlocked: blocked } : {}),
      ...(options.onFailure ? { onFailure: options.onFailure } : {}),
      ...(options.log ? { log: options.log } : {}),
    });
  const settle = async () => {
    for (let i = 0; i < 30; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const store = await deviceDb();
  const self: World = {
    clock,
    server,
    store,
    device: make(store),
    uuid,
    restart(next = self.store, restartOptions = {}) {
      self.device.close();
      self.store = next;
      self.device = make(next, restartOptions.claudeBlocked ?? options.claudeBlocked);
      return self.device;
    },
    connect() {
      self.device.connect(server);
    },
    settle,
    async tick(ms = 0) {
      clock.advance(ms);
      self.device.tick();
      await settle();
    },
    emit(sessionId, events) {
      self.device.runner.device(DEVICE).emitAll(sessionId, events);
    },
    copy() {
      const dir = mkdtempSync(join(tmpdir(), 'vibench-device-store-'));
      dirs.push(dir);
      const path = join(dir, 'sessions.sqlite');
      self.store.client.exec(`VACUUM INTO '${path}'`);
      const client = new DatabaseSync(path);
      return { db: drizzle({ client }) as unknown as SessionsDb, client };
    },
  };
  return self;
}

/** An open of the server's: a Claude session with the server's MCP server (so it waits for the server). */
export function openOf(
  sessionId: string,
  extra: Partial<Omit<CommandPayload<'sessions.open'>, 'options'>> & {
    options?: Partial<CommandPayload<'sessions.open'>['options']>;
  } = {},
): CommandPayload<'sessions.open'> {
  const { options, ...rest } = extra;
  return {
    sessionId,
    options: {
      owner: OWNER,
      deviceId: DEVICE,
      cwd: '/tmp/work',
      agent: 'claude',
      launch: { mcpServers: [{ name: 'coordinator', path: '/mcp/coordinator' }] },
      ...options,
    },
    credential: `credential-of-${sessionId}`,
    ...rest,
  };
}

/** Opens a session, starts it once the server can be reached and has its process report started. */
export async function started(w: World, sessionId: string, extra: Parameters<typeof openOf>[1] = {}): Promise<void> {
  w.server.expect(sessionId);
  const answer = w.device.command('sessions.open', openOf(sessionId, extra));
  if (!answer.ok) throw new Error(`open failed: ${answer.error.code}`);
  await w.settle();
  w.emit(sessionId, [claude.started()]);
  await w.settle();
}

/** Sends an input the way the server does, by its id. */
export function input(w: World, sessionId: string, inputId: string, text = `text of ${inputId}`) {
  return w.device.command('sessions.send', { sessionId, inputId, text });
}

/** A whole turn of the session for these inputs. */
export async function turn(w: World, sessionId: string, inputs: string[], reply = 'done'): Promise<void> {
  w.emit(sessionId, claude.turn({ inputs, reply }));
  await w.settle();
}

type Row = Record<string, unknown>;

/** The device's rows of a session, as the server's copy should have them. */
export function deviceRows(db: SessionsDb, sessionId: string): { session: Row | undefined; items: Row[] } {
  return {
    session: db.select().from(asSessions).where(eq(asSessions.id, sessionId)).get() as Row | undefined,
    items: db.select().from(asItems).where(eq(asItems.sessionId, sessionId)).orderBy(asc(asItems.id)).all() as Row[],
  };
}

/** The server's copy of a session. */
export function replicaRows(w: World, sessionId: string): { session: Row | undefined; items: Row[] } {
  return { session: w.server.sessionRow(sessionId), items: w.server.items(sessionId) };
}

/** The device's sync row of a session. */
export function syncOf(db: SessionsDb, sessionId: string) {
  return db.select().from(asSync).where(eq(asSync.sessionId, sessionId)).get();
}

export const replicaFrames = (frames: SessionsUpMessage[], sessionId?: string) =>
  frames.filter(
    (frame): frame is Extract<SessionsUpMessage, { kind: 'sessions.replica' }> =>
      frame.kind === 'sessions.replica' && (sessionId === undefined || frame.sessionId === sessionId),
  );

export const eventFrames = (frames: SessionsUpMessage[], sessionId?: string) =>
  frames.filter(
    (frame): frame is Extract<SessionsUpMessage, { kind: 'sessions.event' }> =>
      frame.kind === 'sessions.event' && (sessionId === undefined || frame.sessionId === sessionId),
  );
