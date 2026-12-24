import { describe, expect, it } from '@vibench/test-kit';
import fc from 'fast-check';
import { integer, primaryKey, sqliteTable, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { asItems, asSessions, itemColumns, OWN_TABLES, readTables, sessionColumns } from '../src/index.ts';
import { claude } from '../src/testing.ts';
import { currentTurn, interruptOutcome, listItems, readInput, readItem, readSession, toState } from '../src/reads.ts';
import { eventsOf, running, turn } from './support/flow.ts';
import { DEVICE, OWNER, kinds, rig, sendInput, type Rig } from './support/host.ts';

// An input is known by its id (kb/plans/2026-12-07-runtime-layering/sessions-on-device.md D10): send returns
// it, input() reads by it, every event names it. A second open or send with an id that is there already
// changes nothing (D5). The reads take the tables they look at.

const SEED = 20261209;

describe('the events name an input by its id', () => {
  /** An input on its way when the server restarts: unknown, its input_unknown waiting for the resend. */
  async function unknownAfterRestart(r: Rig): Promise<{ id: string; input: string }> {
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    r.restart({ connect: false });
    await r.settle();
    return { id, input };
  }

  it('input_unknown still unknown once the resend is over: handed over, naming the input', async () => {
    const r = await rig();
    const { id, input } = await unknownAfterRestart(r);
    expect(typeof input).toBe('string');
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    await r.tick(3_000);
    expect(r.sessions.input(id, input)?.delivery).toBe('unknown');
    expect(r.taken).toMatchObject([
      { kind: 'started' },
      { kind: 'input_unknown', input, error: null },
      { kind: 'settled' },
    ]);
  });

  it('input_unknown whose input the resend proves delivered: void, never handed over', async () => {
    const r = await rig();
    const { id, input } = await unknownAfterRestart(r);
    const device = r.runner.device(DEVICE);
    device.emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    device.connect(r.sessions);
    await r.settle();
    await r.tick(60_000);
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    expect(kinds(r.taken)).toEqual(['started']);
  });

  it('an end with inputs still queued leaves them queued, lists them by id, and comes back with them', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    const device = r.runner.device(DEVICE);
    device.disconnect();
    const two = sendInput(r, id, 'two');
    await r.settle();
    device.crash();
    device.connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { queued: [two], failed: [] } }]);
    expect(r.sessions.input(id, two)?.delivery).toBe('queued');
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting' });
  });

  it('a turn names the inputs it handled; input() gives the id and the timeline entry', async () => {
    const r = await rig();
    const id = await running(r);
    const one = await turn(r, id, 'one');
    expect(eventsOf(r, 'turn_ended')).toMatchObject([{ inputs: [one], inferred: [], unattributed: [] }]);
    const state = r.sessions.input(id, one)!;
    expect(state).toMatchObject({ inputId: one, delivery: 'delivered', turn: 1 });
    expect(r.sessions.item(id, state.item!)).toMatchObject({ kind: 'user_message', text: 'one' });
    expect(r.sessions.input(id, 'no-such-input')).toBeUndefined();
  });
});

describe('a second open or send with the same id changes nothing', () => {
  it('send with an inputId the session has: the same id back, one item, one command', async () => {
    const r = await rig();
    const id = await running(r);
    const first = r.db.transaction((tx) => r.sessions.send(tx, id, 'one', { inputId: 'in-1' }));
    const again = r.db.transaction((tx) => r.sessions.send(tx, id, 'one', { inputId: 'in-1' }));
    await r.settle();
    expect([first, again]).toEqual(['in-1', 'in-1']);
    expect(r.client.prepare("select count(*) as n from as_items where kind = 'user_message'").get()).toEqual({ n: 1 });
    expect(r.runner.order(id)).toEqual(['start', 'send:one']);
  });

  it('a repeated send of a session that has died since: the id back, no refusal', async () => {
    const r = await rig();
    const id = await running(r);
    r.db.transaction((tx) => r.sessions.send(tx, id, 'one', { inputId: 'in-1' }));
    r.client.prepare('update as_sessions set dead = 1 where id = ?').run(id);
    expect(r.db.transaction((tx) => r.sessions.send(tx, id, 'one', { inputId: 'in-1' }))).toBe('in-1');
    expect(() => r.db.transaction((tx) => r.sessions.send(tx, id, 'two', { inputId: 'in-2' }))).toThrow(
      expect.objectContaining({ code: 'session_dead' }),
    );
  });

  it('open with an id that is there: the id back, one session, one start', async () => {
    const r = await rig();
    const options = { id: 'as_given', owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude' as const };
    const first = r.db.transaction((tx) => r.sessions.open(tx, options));
    const again = r.db.transaction((tx) => r.sessions.open(tx, { ...options, cwd: '/elsewhere' }));
    await r.settle();
    expect([first, again]).toEqual(['as_given', 'as_given']);
    expect(r.sessions.get('as_given')).toMatchObject({ cwd: '/tmp/work', status: 'starting' });
    expect(r.client.prepare('select count(*) as n from as_sessions').get()).toEqual({ n: 1 });
    expect(r.runner.order('as_given')).toEqual(['start']);
  });

  type Step = { kind: 'open'; session: number } | { kind: 'send'; session: number; input: number };

  /** A run of opens and sends with ids, each session opened before its sends. */
  const steps = fc
    .array(fc.tuple(fc.integer({ min: 0, max: 2 }), fc.integer({ min: 0, max: 5 })), { minLength: 1, maxLength: 12 })
    .map((draws) => {
      const opened = new Set<number>();
      const used = new Set<string>();
      const out: Step[] = [];
      for (const [session, input] of draws) {
        if (!opened.has(session)) {
          opened.add(session);
          out.push({ kind: 'open', session });
        }
        if (used.has(`${session}:${input}`)) continue;
        used.add(`${session}:${input}`);
        out.push({ kind: 'send', session, input });
      }
      return out;
    });

  async function play(list: Step[]): Promise<unknown> {
    const r = await rig();
    const started = new Set<string>();
    for (const step of list) {
      const sessionId = `as_s${step.session}`;
      r.db.transaction((tx) =>
        step.kind === 'open'
          ? r.sessions.open(tx, { id: sessionId, owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude' })
          : r.sessions.send(tx, sessionId, `text ${step.input}`, { inputId: `in-${step.session}-${step.input}` }),
      );
      await r.settle();
      // The device starts a session once, however often its open came.
      if (step.kind === 'open' && !started.has(sessionId)) {
        started.add(sessionId);
        r.runner.device(DEVICE).emit(sessionId, claude.started());
        await r.settle();
      }
    }
    await r.tick(5_000);
    return {
      sessions: r.client.prepare('select * from as_sessions order by id').all(),
      items: r.client.prepare('select * from as_items order by id').all(),
      commands: r.runner.commands.map((command) => [command.name, command.target, JSON.stringify(command.payload)]),
      events: r.taken.map(({ id, ...event }) => event),
    };
  }

  // Four draws a test: all forty in one went past its five seconds on a busy machine.
  const firsts = Array.from({ length: 10 }, (_, nth) => nth * 4);
  it.each(firsts)('property (fixed seed), from draw %i: any run with steps repeated ends as the run without the repeats', async (from) => {
    await fc.assert(
      fc.asyncProperty(steps, fc.array(fc.nat(), { maxLength: 6 }), async (list, repeats) => {
        const repeated = [...list];
        for (const pick of repeats) {
          const at = pick % repeated.length;
          // A step again right after itself or later: what a resent command is.
          repeated.splice(at + 1 + (pick % 2) * (repeated.length - at - 1), 0, repeated[at]!);
        }
        expect(await play(repeated)).toEqual(await play(list));
      }),
      // A path of one number starts at that draw of the seed's.
      { seed: SEED, numRuns: 4, path: String(from) },
    );
  });
});

describe('the reads take the tables they look at', () => {
  // Another pair made from the same columns, as the server's replica is.
  const otherSessions = sqliteTable('as_other_sessions', sessionColumns());
  const otherItems = sqliteTable('as_other_items', { id: integer('id').notNull(), ...itemColumns() }, (table) => [
    primaryKey({ columns: [table.sessionId, table.id] }),
    uniqueIndex('as_other_items_input_uuid').on(table.sessionId, table.inputUuid),
  ]);
  const OTHER = readTables(otherSessions, otherItems);

  it('a copy of the rows in another pair reads as the package’s own', async () => {
    const r = await rig();
    const id = await running(r);
    const one = await turn(r, id, 'one', {
      tools: [{ id: 'tool-1', name: 'Bash', input: { command: 'ls' }, result: 'a' }],
    });
    r.runner.hold('send');
    const two = sendInput(r, id, 'two');
    await r.settle();
    const db = r.db;
    const reads = (t: typeof OWN_TABLES) => {
      const row = readSession(db, t, id)!;
      return {
        row,
        state: toState(db, t, row, false),
        turn: currentTurn(db, t, id),
        one: readInput(db, t, id, one),
        two: readInput(db, t, id, two),
        page: listItems(db, t, id, { limit: 2 }),
        forward: listItems(db, t, id, { after: 0, limit: 100, detail: true }),
        upTo: listItems(db, t, id, { upToTurn: 1 }),
        item: readItem(db, t, id, readInput(db, t, id, one)!.item!, true),
      };
    };
    const own = reads(OWN_TABLES);
    // The rows moved to the other pair: what reads them there can only be reading that pair.
    r.client.exec(
      'create table as_other_sessions as select * from as_sessions; create table as_other_items as select * from as_items;',
    );
    r.client.exec('delete from as_items; delete from as_sessions;');
    expect(reads(OTHER)).toEqual(own);
    expect(own).toMatchObject({ turn: 2, two: { delivery: 'sending' }, state: { working: true, interruptible: true } });
  });

  it('two pairs not made from the package’s columns are refused', () => {
    expect(() => readTables(asItems, asSessions)).toThrow();
  });

  it('interrupt’s outcome is a pure function of the row and whether inputs wait', () => {
    const row = (
      status: 'starting' | 'running' | 'ended',
      turnActive: boolean,
      backgroundTasks: number,
      more: { issues?: boolean; compacting?: boolean; stopRequested?: boolean } = {},
    ) => ({
      status,
      turnActive,
      backgroundTasks,
      policy: { afterHalt: 'resume' as const, tasks: null, ...(more.issues ? { statusItems: true } : {}) },
      compacting: more.compacting ? { since: '2026-12-10T00:00:00.000Z' } : null,
      stopRequested: more.stopRequested ?? false,
    });
    expect(interruptOutcome(row('starting', false, 0), true)).toBe('not_running');
    expect(interruptOutcome(row('ended', true, 0), true)).toBe('not_running');
    expect(interruptOutcome(row('running', true, 0), false)).toBe('turn');
    expect(interruptOutcome(row('running', false, 0), true)).toBe('turn');
    expect(interruptOutcome(row('running', false, 2), false)).toBe('background_only');
    expect(interruptOutcome(row('running', false, 0), false)).toBe('idle');
    // An Issue's session (决定 28 D7, D8): starting, and a compaction not receipted yet, have a turn; a Coordinator's not.
    expect(interruptOutcome(row('starting', false, 0, { issues: true }), false)).toBe('turn');
    expect(interruptOutcome(row('starting', false, 0, { issues: true, stopRequested: true }), false)).toBe('not_running');
    expect(interruptOutcome(row('running', false, 0, { issues: true, compacting: true }), false)).toBe('turn');
    expect(interruptOutcome(row('running', false, 0, { compacting: true }), false)).toBe('idle');
    expect(interruptOutcome(row('ended', false, 0, { issues: true, compacting: true }), false)).toBe('not_running');
  });
});
