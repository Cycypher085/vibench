import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { asOutbox, type SessionsEvent } from '../src/index.ts';
import { claude, fail, twice } from '../src/testing.ts';
import { DEVICE, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// Criterion 7 (kb/plans/coordinator/sessions-package.md「outbox」): what the package hands over is
// handled exactly once by its user, whenever the server restarts, as long as the user consumes it in
// its own transaction before writing. Per session, in order; one session's trouble stops only it.

async function running(r: Rig, options: { owner?: string; observeGit?: boolean } = {}): Promise<string> {
  const id = openSession(r, {
    observeGit: options.observeGit ?? false,
    ...(options.owner ? { owner: options.owner } : {}),
  });
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
  return id;
}

/** A turn of one input, the device's side of it. */
async function turn(r: Rig, id: string, text: string): Promise<void> {
  sendInput(r, id, text);
  await r.settle();
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], reply: text.toUpperCase() }));
  await r.settle();
}

const keyOf = (event: SessionsEvent) => `${event.sessionId}:${event.kind}:${event.id}`;

describe('exactly once', () => {
  it('restarts: before git answers, after git and before the user, and a user’s rolled back transaction', async () => {
    const r = await rig();
    const id = await running(r, { observeGit: true });
    // 1. The turn's end is stored, git has not answered: the restart lets it go without git.
    r.runner.hold('gitStatus');
    await turn(r, id, 'one');
    expect(kinds(r.taken)).toEqual(['started']);
    r.restart();
    await r.settle();
    expect(r.taken.at(-1)).toMatchObject({ kind: 'turn_ended', turn: 1, git: null });
    r.runner.release('gitStatus');
    await r.settle();

    // 2. Git has answered, the user has not taken it: handed over again after the restart.
    const user = r.sessions;
    user.onEvent('u', () => {});
    await turn(r, id, 'two');
    await r.tick(5_000);
    expect(r.taken.filter((event) => event.kind === 'turn_ended')).toHaveLength(1);
    r.restart();
    await r.settle();
    expect(r.taken.filter((event) => event.kind === 'turn_ended')).toMatchObject([
      { turn: 1, git: null },
      { turn: 2, git: { head: 'c0ffee0' } },
    ]);

    // 3. The user's transaction rolls back after consuming: the next tick hands it over again.
    let rollbacks = 1;
    r.sessions.onEvent('u', (event) => {
      try {
        r.db.transaction((tx) => {
          if (!r.sessions.consume(tx, event.id)) return;
          if (rollbacks-- > 0) throw new Error('the user’s write failed');
          r.taken.push(event);
        });
      } catch {
        // the delivery round of this session ends here
      }
    });
    await turn(r, id, 'three');
    expect(
      r.taken.filter((event) => event.kind === 'turn_ended').map((event) => (event as { turn: number }).turn),
    ).toEqual([1, 2]);
    await r.tick(1_000);
    await r.tick(3_000);
    const turns = r.taken
      .filter((event) => event.kind === 'turn_ended')
      .map((event) => (event as { turn: number }).turn);
    expect(turns).toEqual([1, 2, 3]);
    expect(new Set(r.taken.map(keyOf)).size).toBe(r.taken.length);
  });

  it('the same event handed over twice: the second consume says it was handled', async () => {
    const r = await rig();
    const id = openSession(r, { owner: 'twice', observeGit: false });
    const seen: [number, boolean][] = [];
    r.sessions.onEvent(
      'twice',
      twice((event) => r.db.transaction((tx) => seen.push([event.id, r.sessions.consume(tx, event.id)]))),
    );
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(seen.map(([, taken]) => taken)).toEqual([true, false]);
  });

  it('one run reported started twice (claude-idle has it so): one started', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(kinds(r.taken)).toEqual(['started']);
  });

  it('a native event delivered twice adds nothing', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'one');
    await r.settle();
    const device = r.runner.device(DEVICE);
    const events = device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], reply: 'ONE' }));
    for (const event of events) device.deliver(event);
    await r.settle();
    expect(kinds(r.taken)).toEqual(['started', 'turn_ended']);
  });
});

describe('order and isolation', () => {
  it('a session’s first event failing holds back that session’s later ones; other sessions and owners go on', async () => {
    const r = await rig();
    const stuck = openSession(r, { owner: 'a', observeGit: false });
    const fine = openSession(r, { owner: 'a', observeGit: false });
    const other = openSession(r, { owner: 'b', observeGit: false });
    const byOwner: Record<string, SessionsEvent[]> = { a: [], b: [] };
    const take = (owner: string) => (event: SessionsEvent) => {
      if (event.sessionId === stuck && event.kind === 'started') throw new Error('cannot take it now');
      r.db.transaction((tx) => {
        if (r.sessions.consume(tx, event.id)) byOwner[owner]!.push(event);
      });
    };
    r.sessions.onEvent('a', take('a'));
    r.sessions.onEvent('b', take('b'));
    await r.settle();
    const device = r.runner.device(DEVICE);
    for (const id of [stuck, fine, other]) device.emit(id, claude.started());
    await r.settle();
    for (const id of [stuck, fine, other]) await turn(r, id, `to ${id}`);
    await r.tick(1_000);
    expect(byOwner.a!.map((event) => [event.sessionId, event.kind])).toEqual([
      [fine, 'started'],
      [fine, 'turn_ended'],
    ]);
    expect(byOwner.b!.map((event) => [event.sessionId, event.kind])).toEqual([
      [other, 'started'],
      [other, 'turn_ended'],
    ]);
  });

  it('two inputs that fail one after the other: two events', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('send', fail('invalid_input'));
    r.runner.next('send', fail('invalid_input'));
    const one = sendInput(r, id, 'one');
    const two = sendInput(r, id, 'two');
    await r.settle();
    expect(
      r.taken.filter((event) => event.kind === 'input_failed').map((event) => (event as { input: string }).input),
    ).toEqual([one, two]);
  });

  it('an owner without a handler keeps its events until one is registered', async () => {
    const r = await rig();
    const id = await running(r, { owner: 'late' });
    expect(
      r.db
        .select()
        .from(asOutbox)
        .where(eq(asOutbox.sessionId, id))
        .all()
        .map((row) => row.state),
    ).toEqual(['ready']);
    const late: SessionsEvent[] = [];
    r.sessions.onEvent('late', (event) =>
      r.db.transaction((tx) => r.sessions.consume(tx, event.id) && late.push(event)),
    );
    await r.settle();
    expect(kinds(late)).toEqual(['started']);
  });

  it('a waiting event holds back the session’s later ones until it goes', async () => {
    const r = await rig();
    const id = await running(r, { observeGit: true });
    r.runner.hold('gitStatus');
    await turn(r, id, 'one');
    r.runner.device(DEVICE).emit(id, claude.ended('exited', { exitCode: 0 }));
    await r.settle();
    expect(kinds(r.taken)).toEqual(['started']);
    await r.tick(5_000);
    expect(kinds(r.taken)).toEqual(['started', 'turn_ended', 'ended']);
  });
});
