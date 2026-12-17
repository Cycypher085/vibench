import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { asOutbox } from '../src/index.ts';
import { claude, fail, type NativeEvent } from '../src/testing.ts';
import { DEVICE, inputItem, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// An input's delivery (kb/plans/coordinator/sessions-package.md「送达状态」) and criterion 8: every
// change is conditional; a native message that mentions the input proves it was taken whatever its
// command said; unknown is never sent again; after a server restart an input on its way is unknown,
// reported only once the device has resent what it has.

async function running(r: Rig, owner?: string): Promise<string> {
  const id = openSession(r, { observeGit: false, ...(owner ? { owner } : {}) });
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
  return id;
}

describe('the send command’s result', () => {
  it('success: delivered', async () => {
    const r = await rig();
    const id = await running(r);
    const input = sendInput(r, id, 'one');
    await r.settle();
    expect(r.sessions.input(id, input)).toMatchObject({ delivery: 'delivered', turn: null });
    expect(inputItem(r, id, input)).toMatchObject({ delivery: 'delivered' });
  });

  it('an explicit error: failed, one input_failed; a session that was not at work settles again', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('send', fail('session_not_found', 'no such session'));
    const input = sendInput(r, id, 'one');
    await r.settle();
    expect(r.sessions.input(id, input)?.delivery).toBe('failed');
    expect(inputItem(r, id, input)).toMatchObject({ delivery: 'failed', error: 'no such session' });
    expect(r.taken).toMatchObject([
      { kind: 'started' },
      { kind: 'input_failed', input, error: { code: 'session_not_found' } },
    ]);
    await r.tick(3_000);
    expect(kinds(r.taken)).toEqual(['started', 'input_failed', 'settled']);
    expect(r.sessions.get(id)).toMatchObject({ working: false, busySince: null });
  });

  it('refused before it went out: queued again, sent on the next tick', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('send', fail('dispatcher_offline'));
    const input = sendInput(r, id, 'one');
    await r.settle();
    expect(r.sessions.input(id, input)).toMatchObject({ delivery: 'queued', sentAt: null });
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start', 'send:one', 'send:one']);
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
  });

  it('no answer: unknown, one input_unknown, never sent again', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('send', fail('command_timeout'));
    const input = sendInput(r, id, 'one');
    await r.settle();
    await r.tick(60_000);
    expect(r.sessions.input(id, input)?.delivery).toBe('unknown');
    // An unknown input is no work: the session settles.
    expect(r.taken).toMatchObject([
      { kind: 'started' },
      { kind: 'input_unknown', input },
      { kind: 'settled', cause: 'input' },
    ]);
    expect(r.runner.of('send', id)).toHaveLength(1);
  });

  it('delivered by a native message first, then the command times out: still delivered, no input_unknown', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    await r.settle();
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    r.runner.pending('send')[0]!.resolve(fail('command_timeout'));
    await r.settle();
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    expect(kinds(r.taken)).toEqual(['started']);
  });

  it('unknown, then a native message mentions it: delivered, and its input_unknown nobody took is void', async () => {
    const r = await rig();
    const id = await running(r, 'nobody');
    r.runner.next('send', fail('command_timeout'));
    const input = sendInput(r, id, 'one');
    await r.settle();
    const [unknown] = r.db.select().from(asOutbox).where(eq(asOutbox.kind, 'input_unknown')).all();
    expect(unknown?.state).toBe('ready');
    r.runner.device(DEVICE).emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    await r.settle();
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    expect(r.db.select().from(asOutbox).where(eq(asOutbox.id, unknown!.id)).get()?.state).toBe('void');
  });

  it('unknown, taken by its user, then proved delivered: the input changes, the taken event stays as it was', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('send', fail('command_timeout'));
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    await r.settle();
    expect(kinds(r.taken)).toEqual(['started', 'input_unknown']);
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    expect(r.db.select().from(asOutbox).where(eq(asOutbox.kind, 'input_unknown')).get()?.state).toBe('consumed');
  });
});

describe('a server restart (criterion 8)', () => {
  it('queued inputs go out; one on its way is unknown and not sent again', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    const sent = sendInput(r, id, 'sent');
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    const queued = sendInput(r, id, 'queued');
    await r.settle();
    r.restart();
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:sent', 'send:queued']);
    expect(r.sessions.input(id, sent)?.delivery).toBe('unknown');
    expect(r.sessions.input(id, queued)?.delivery).toBe('sending');
  });

  it('the device resends a native message with the input: delivered, no input_unknown was ever handed over', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    r.restart({ connect: false });
    device.connect(r.sessions, { replay: false });
    await r.settle();
    expect(r.sessions.get(id)?.replaying).toBe(true);
    device.replay();
    await r.settle();
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    await r.tick(60_000);
    expect(kinds(r.taken)).toEqual(['started']);
  });

  it('the device has resent everything and the input is not there: only then input_unknown', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emit(id, claude.text('something else'));
    device.emit(id, claude.text('and more'));
    r.restart({ connect: false });
    device.connect(r.sessions, { replay: false });
    device.replay(id, 1);
    await r.settle();
    expect(kinds(r.taken)).toEqual(['started']);
    device.replay(id);
    await r.settle();
    expect(r.taken).toMatchObject([{ kind: 'started' }, { kind: 'input_unknown', input, error: null }]);
  });

  it('a device that does not come back: input_unknown after replayGraceMs', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    sendInput(r, id, 'one');
    await r.settle();
    r.restart({ connect: false });
    await r.tick(29_000);
    expect(kinds(r.taken)).toEqual(['started']);
    await r.tick(1_000);
    // An unknown input holds nothing, but the settle waits with its input_unknown (R23): both go after replayGraceMs.
    expect(kinds(r.taken)).toEqual(['started', 'input_unknown', 'settled']);
  });

  it('nothing goes to a session while its old events are resent', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emit(id, claude.text('missed'));
    sendInput(r, id, 'later');
    r.restart({ connect: false });
    device.connect(r.sessions, { replay: false });
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start']);
    device.replay();
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:later']);
  });
});

// Review R2: replayGraceMs is for a device that does not come back. One that is connected and said in its
// hello how far it resends gets that far before an input the restart left unknown is handed over.
describe('an input left unknown while the device resends', () => {
  async function unknownAfterRestart(r: Rig): Promise<{ id: string; input: string }> {
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    r.restart({ connect: false });
    device.connect(r.sessions, { replay: false });
    await r.settle();
    return { id, input };
  }

  it('a slow resend: the input_unknown waits past replayGraceMs; the resend proves it delivered, nothing is handed over', async () => {
    const r = await rig();
    const { id, input } = await unknownAfterRestart(r);
    await r.tick(60_000);
    expect(r.sessions.get(id)?.replaying).toBe(true);
    expect(kinds(r.taken)).toEqual(['started']);
    r.runner.device(DEVICE).replay();
    await r.settle();
    await r.tick(60_000);
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    // The settle waited with the input_unknown (R23); taken and not handled, it is the same stretch of work.
    expect(kinds(r.taken)).toEqual(['started']);
    expect(r.sessions.get(id)?.working).toBe(true);
  });

  it('the connection drops while it resends: replayGraceMs from the restart, then input_unknown', async () => {
    const r = await rig();
    const { input } = await unknownAfterRestart(r);
    r.runner.device(DEVICE).disconnect();
    await r.tick(29_999);
    expect(kinds(r.taken)).toEqual(['started']);
    await r.tick(1);
    expect(r.taken).toMatchObject([{ kind: 'started' }, { kind: 'input_unknown', input }, { kind: 'settled' }]);
  });
});

// Review R23: the settle of a session the restart left with only an unknown input waits as long as that
// input's input_unknown waits for the resend: a resend that proves the agent at work hands over no settled
// of the stretch before; it is the same stretch going on. A device that does not come back gets both
// after replayGraceMs, as before.
describe('the settle while an unknown input waits for the resend', () => {
  const busySeq = (r: Rig, id: string) =>
    (r.client.prepare('select busy_seq from as_sessions where id = ?').get(id) as { busy_seq: number }).busy_seq;

  async function unknownWhileAway(r: Rig, natives: (uuid: string) => NativeEvent[]): Promise<{ id: string; input: string; uuid: string }> {
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    const uuid = r.runner.inputId(id, 'one');
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emitAll(id, natives(uuid));
    r.restart({ connect: false });
    await r.settle();
    return { id, input, uuid };
  }

  it('the device comes back after the settle was due and resends the agent at work: no settled, the stretch goes on', async () => {
    const r = await rig();
    const { id, input, uuid } = await unknownWhileAway(r, (uuid) => [...claude.taken(uuid), claude.text('working')]);
    const stretch = busySeq(r, id);
    await r.tick(5_000);
    expect(kinds(r.taken)).toEqual(['started']);
    const device = r.runner.device(DEVICE);
    device.connect(r.sessions);
    await r.settle();
    await r.tick(1_000);
    expect(r.sessions.input(id, input)?.delivery).toBe('delivered');
    expect(kinds(r.taken)).toEqual(['started']);
    expect(r.sessions.get(id)).toMatchObject({ working: true, inTurn: true });
    expect(busySeq(r, id)).toBe(stretch);
    device.emit(id, claude.result({ inputs: [uuid] }));
    await r.settle();
    await r.tick(3_000);
    expect(kinds(r.taken)).toEqual(['started', 'turn_ended', 'settled']);
    expect(r.taken.at(-1)).toMatchObject({ kind: 'settled', busySeq: stretch });
  });

  it('the device comes back and has nothing of the input: input_unknown, then the settled, quiet since the restart', async () => {
    const r = await rig();
    const { id, input } = await unknownWhileAway(r, () => []);
    const restartedAt = r.clock.now().toISOString();
    await r.tick(5_000);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    await r.tick(1_000);
    expect(r.taken).toMatchObject([{ kind: 'started' }, { kind: 'input_unknown', input }, { kind: 'settled', at: restartedAt }]);
    expect(r.sessions.get(id)?.working).toBe(false);
  });
});

// Review R9: an input whose send is refused before it went out after its session ended can never go out:
// it fails, and its user hears so (the ended event listed it as handed over). An explicit error after the
// end is news the same way.
describe('a send refused or failed after the end', () => {
  // session_not_found: an explicit error, failed already before; the input_failed is what is new.
  for (const code of ['shutting_down', 'dispatcher_offline', 'session_not_found'])
    it(`${code}: failed, one input_failed, never sent again`, async () => {
      const r = await rig();
      const id = await running(r);
      r.runner.hold('send');
      const input = sendInput(r, id, 'one');
      await r.settle();
      r.runner.device(DEVICE).emit(id, claude.ended('lost'));
      await r.settle();
      r.runner.pending('send')[0]!.resolve(fail(code));
      await r.settle();
      await r.tick(60_000);
      expect(r.sessions.input(id, input)?.delivery).toBe('failed');
      expect(r.taken).toMatchObject([
        { kind: 'started' },
        { kind: 'ended', lastEnd: { handed: [input] } },
        { kind: 'input_failed', input, error: { code } },
      ]);
      expect(r.runner.of('send', id)).toHaveLength(1);
    });
});
