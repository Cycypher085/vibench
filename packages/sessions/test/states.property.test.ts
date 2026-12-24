import fc from 'fast-check';
import { expect, it } from '@vibench/test-kit';
import type { SessionsDb } from '../src/host.ts';
import { asItems, asSessions, type SessionRow } from '../src/schema.ts';
import { createSessionsProxy } from '../src/remote/proxy.ts';
import { asCommands, asReplicaItems, asReplicaSessions, asReplicaSync, type CommandRow } from '../src/remote/schema.ts';
import type { SessionsApi } from '../src/sessions.ts';
import type { SessionState } from '../src/types.ts';
import { DEVICE, OWNER, rig } from './support/host.ts';
import { ProxyWorld } from './support/proxy.ts';

// states reads many sessions at once, get one: for any set of sessions both say the same of each, on the package's
// own tables and on the server's replica. get being states of one, what the replica alone does not say (inputs the
// device has not shown, a stop on its way, a session that is gone) is also worked out here from what was put in.

const explore = Number(process.env.VIBENCH_PROPERTY_RUNS);
const options = explore > 0 ? { numRuns: explore } : { seed: 20261222, numRuns: 60 };

const time = fc.integer({ min: 0, max: 7200 }).map((s) => new Date(Date.UTC(2026, 11, 1, 8) + s * 1000).toISOString());
const orNull = <T>(arbitrary: fc.Arbitrary<T>) => fc.option(arbitrary, { nil: null });

/** What the session's row says. */
const row = fc.record({
  status: fc.constantFrom('starting' as const, 'running' as const, 'running' as const, 'ended' as const),
  dead: fc.boolean(),
  turnActive: fc.boolean(),
  busySince: orNull(time),
  quietSince: orNull(time),
  recovering: orNull(time),
  stopRequested: fc.boolean(),
  backgroundTasks: fc.nat({ max: 2 }),
  usage: orNull(
    fc.record({ phase: fc.constantFrom('waiting' as const, 'continuing' as const), hitAt: time }).map((usage) => ({
      ...usage,
      resetsAt: null,
      window: null,
      continueAt: null,
      manualReason: null,
      rearms: 0,
      turn: 1,
    })),
  ),
  policy: fc.boolean().map((statusItems) => ({ afterHalt: 'resume' as const, tasks: null, statusItems })),
  launch: fc.boolean().map((ask) => (ask ? { requests: 'ask' as const } : {})),
});

/** An input on the timeline; the ones no turn handled hold an interrupt's turn. */
const input = fc.record({
  delivery: fc.constantFrom(
    'queued' as const,
    'sending' as const,
    'delivered' as const,
    'unknown' as const,
    'failed' as const,
  ),
  turn: orNull(fc.constant(1)),
  turnUnknown: fc.boolean(),
});
const request = fc.record({ pending: fc.boolean(), native: fc.boolean(), detached: fc.boolean() });

/** A command of the proxy; shown: a send whose input is on the timeline already. */
const command = fc.record({
  kind: fc.constantFrom<CommandRow['kind'][]>(
    'send',
    'send',
    'send',
    'stop',
    'interrupt',
    'answer',
    'compact',
    'configure',
  ),
  state: fc.constantFrom<CommandRow['state'][]>('pending', 'sent', 'done', 'failed'),
  confirmed: fc.boolean(),
  createdAt: time,
  shown: fc.boolean(),
});
const session = fc.record({
  row,
  inputs: fc.array(input, { maxLength: 2 }),
  requests: fc.array(request, { maxLength: 2 }),
  sync: fc.record({
    dead: fc.constantFrom(false, false, false, true),
    lost: fc.constantFrom(false, false, false, true),
    origin: fc.constantFrom('device' as const, 'device' as const, 'pending' as const, 'legacy' as const),
    offline: orNull(fc.record({ since: time, reported: fc.boolean(), waitSeq: fc.constant(-1) })),
  }),
  open: fc.record({
    stop: fc.boolean(),
    state: fc.constantFrom('sent' as const, 'done' as const),
    confirmed: fc.boolean(),
  }),
  commands: fc.array(command, { maxLength: 4 }),
});
type Session = typeof session extends fc.Arbitrary<infer T> ? T : never;
const sessions = fc.array(session, { minLength: 1, maxLength: 6 });

const at = '2026-12-01T08:00:00.000Z';
const idOf = (index: number) => `as_${index}`;

function rowOf(id: string, values: Session['row']) {
  return {
    id,
    owner: OWNER,
    deviceId: DEVICE,
    cwd: '/tmp/work',
    agent: 'claude' as const,
    observeGit: false,
    createdAt: at,
    updatedAt: at,
    ...values,
  };
}
type NewItem = Omit<typeof asItems.$inferInsert, 'id'>;
function itemsOf(id: string, { inputs, requests }: Session): NewItem[] {
  const base = { sessionId: id, createdAt: at, updatedAt: at };
  return [
    ...inputs.map((values, n) => ({
      ...base,
      ...values,
      ord: n + 1,
      kind: 'user_message',
      inputUuid: `${id}-item-${n}`,
      data: { kind: 'user_message' as const, text: 'go', delivery: 'delivered' as const },
    })),
    ...requests.map(({ pending, native, detached }, n) => ({
      ...base,
      kind: 'request',
      requestId: `${id}-request-${n}`,
      data: {
        kind: 'request',
        requestId: `${id}-request-${n}`,
        state: pending ? 'pending' : 'answered',
        detached,
        request: { kind: 'plan', native },
      } as never,
    })),
  ];
}

/** states of all of them, of one twice and of none the tables have, is get of each. */
function check(api: SessionsApi, count: number): Map<string, SessionState> {
  const ids = Array.from({ length: count }, (_, i) => idOf(i));
  const states = api.states([...ids, 'missing', ids[0]!]);
  expect([...states.keys()].sort()).toEqual([...ids].sort());
  for (const id of ids) expect(states.get(id)).toEqual(api.get(id)!);
  expect(api.get('missing')).toBeUndefined();
  expect(api.states([])).toEqual(new Map());
  return states;
}

const handled = (one: Session) => one.inputs.every((i) => i.delivery === 'failed' || i.turn !== null || i.turnUnknown);

it('the package: states of any sessions is get of each', async () => {
  const r = await rig();
  fc.assert(
    fc.property(sessions, (all) => {
      r.db.delete(asItems).run();
      r.db.delete(asSessions).run();
      r.db
        .insert(asSessions)
        .values(all.map((one, index) => rowOf(idOf(index), one.row)))
        .run();
      const items = all.flatMap((one, index) => itemsOf(idOf(index), one));
      if (items.length) r.db.insert(asItems).values(items).run();
      const states = check(r.sessions, all.length);
      for (const [index, one] of all.entries()) {
        const { status, turnActive, launch } = one.row;
        const asked = one.requests.filter((q) => q.pending && q.native && !q.detached).length;
        expect(states.get(idOf(index))).toMatchObject({
          interruptible: status === 'running' && (turnActive || !handled(one)),
          asking: launch.requests === 'ask' && status !== 'ended' ? asked : 0,
        });
      }
    }),
    options,
  );
});

/** What the reads add to the replica's row (D27), from what was put in. */
function expected(one: Session, replaying: boolean) {
  const { row: r, sync, open, commands } = one;
  const dead = r.dead || sync.dead || sync.lost || sync.origin === 'legacy';
  const unshown = commands.filter((c) => c.kind === 'send' && c.state !== 'failed' && !c.shown).map((c) => c.createdAt);
  const earliest = unshown.sort()[0];
  const words = [{ kind: 'open', ...open }, ...commands.map((c) => ({ ...c, stop: false }))].filter(
    (c) => ['open', 'send', 'stop', 'answer', 'compact'].includes(c.kind) && c.state !== 'failed',
  );
  const last = words.at(-1)!;
  const stopping = !(last.state === 'done' && last.confirmed) && (last.kind === 'stop' || last.stop);
  const live = r.status !== 'ended';
  const busy = [r.busySince, live ? earliest : undefined].filter((t) => t != null).sort()[0] ?? null;
  const running = r.status === 'running' || (r.policy.statusItems && r.status === 'starting' && !r.stopRequested);
  return {
    dead,
    replaying,
    stopRequested: r.stopRequested || stopping,
    busySince: busy,
    quietSince: live && earliest !== undefined && r.busySince === null ? null : r.quietSince,
    working: live && busy !== null,
    interruptible: live && earliest !== undefined ? running : r.status === 'running' && (r.turnActive || !handled(one)),
    recovering: r.recovering !== null || (!live && earliest !== undefined && !dead),
    wait:
      r.usage?.phase === 'waiting'
        ? expect.objectContaining({ kind: 'usage_limit', since: r.usage.hitAt })
        : sync.offline?.reported
          ? expect.objectContaining({ kind: 'device_offline', since: sync.offline.since })
          : null,
  } satisfies Partial<Record<keyof SessionState, unknown>>;
}

/** The items of a session on the replica: its own, and the inputs of the commands that are shown. */
function replicaItemsOf(sessionId: string, one: Session) {
  const base = { sessionId, createdAt: at, updatedAt: at };
  const shown = one.commands.flatMap((c, n) =>
    c.kind === 'send' && c.shown
      ? [
          {
            ...base,
            kind: 'user_message',
            inputUuid: `${sessionId}-command-${n}`,
            ord: 100 + n,
            delivery: 'delivered' as const,
            turn: 1,
            data: { kind: 'user_message' as const, text: 'go', delivery: 'delivered' as const },
          },
        ]
      : [],
  );
  return [...itemsOf(sessionId, one), ...shown].map((item, n) => ({ id: n + 1, ...item }));
}

function commandsOf(sessionId: string, one: Session) {
  const { stop, ...open } = one.open;
  const base = { sessionId, deviceId: DEVICE };
  return [
    {
      ...base,
      kind: 'open' as const,
      key: sessionId,
      payload: { sessionId, ...(stop ? { stop } : {}) },
      createdAt: at,
      ...open,
    },
    ...one.commands.map(({ shown: _shown, ...values }, n) => ({
      ...base,
      key: `${sessionId}-command-${n}`,
      payload: { sessionId, text: 'go' },
      ...values,
    })),
  ];
}

function put(db: SessionsDb, all: Session[]): void {
  for (const table of [asCommands, asReplicaItems, asReplicaSync, asReplicaSessions]) db.delete(table).run();
  const each = <T>(of: (id: string, one: Session) => T[]) => all.flatMap((one, index) => of(idOf(index), one));
  db.insert(asReplicaSessions)
    .values(each((id, one) => [rowOf(id, one.row) as SessionRow]))
    .run();
  db.insert(asReplicaSync)
    .values(each((sessionId, one) => [{ sessionId, deviceId: DEVICE, ...one.sync }]))
    .run();
  const items = each(replicaItemsOf);
  if (items.length) db.insert(asReplicaItems).values(items).run();
  db.insert(asCommands).values(each(commandsOf)).run();
}

it.each(['offline', 'replaying', 'synced'] as const)(
  'the proxy, its device %s: states of any sessions is get of each, with what the device has not shown yet',
  async (device) => {
    const w = await ProxyWorld.create();
    const host = w.host();
    const proxy = createSessionsProxy({ ...host, link: { ...host.link, online: () => device !== 'offline' } });
    if (device === 'synced') proxy.onFrame(DEVICE, { kind: 'sessions.synced', missing: [] });
    fc.assert(
      fc.property(sessions, (all) => {
        put(w.server.db, all);
        const states = check(proxy, all.length);
        for (const [index, one] of all.entries())
          expect(states.get(idOf(index))).toMatchObject(expected(one, device === 'replaying'));
      }),
      options,
    );
  },
);
