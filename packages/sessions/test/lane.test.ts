import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { asSessions } from '../src/index.ts';
import { claude, fail } from '../src/testing.ts';
import { DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';
import { turnsOf } from './support/play.ts';

// The lane (kb/plans/coordinator/sessions-package.md「发命令的道」), criterion 2, and the steps on what
// cannot go out, unexpected requests and close(), and on the caller's transaction: commands go in the
// order they were asked for, without waiting for the one before; an interrupt ends the turn there is
// when it is called and no other; nothing goes while Claude is paused but the stop and the interrupt;
// a caller's rolled back transaction sends nothing.

async function running(r: Rig): Promise<string> {
  const id = openSession(r, { observeGit: false });
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
  return id;
}

const interrupt = (r: Rig, id: string) => r.db.transaction((tx) => r.sessions.interrupt(tx, id));

describe('the order of commands', () => {
  it('in a turn, an input goes at once', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).emit(id, claude.text('working'));
    await r.settle();
    sendInput(r, id, 'more');
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:more']);
  });

  it('an input without its receipt, then an interrupt: the interrupt goes at once', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    sendInput(r, id, 'one');
    await r.settle();
    expect(interrupt(r, id)).toBe('turn');
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:one', 'interrupt']);
    expect(r.runner.pending('send')).toHaveLength(1);
  });

  it('an interrupt, then an input: the input goes after the interrupt', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).emit(id, claude.text('working'));
    await r.settle();
    r.db.transaction((tx) => {
      r.sessions.interrupt(tx, id);
      r.sessions.send(tx, id, 'after');
    });
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'interrupt', 'send:after']);
  });

  it('send, interrupt, send in one transaction, then a restart: the same order after it', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).disconnect();
    r.db.transaction((tx) => {
      r.sessions.send(tx, id, 'before');
      expect(r.sessions.interrupt(tx, id)).toBe('turn');
      r.sessions.send(tx, id, 'after');
    });
    await r.settle();
    r.restart();
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:before', 'interrupt', 'send:after']);
  });

  it('the interrupt’s receipt is lost, its turn ended, the next began, the server restarts: no interrupt again', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    device.emit(id, claude.text('working'));
    r.runner.hold('interrupt');
    interrupt(r, id);
    await r.settle();
    device.emit(id, claude.result({ inputs: [r.runner.inputId(id, 'one')], end: 'interrupted' }));
    sendInput(r, id, 'two');
    await r.settle();
    device.emit(id, claude.text('the next turn'));
    await r.settle();
    r.restart();
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:one', 'interrupt', 'send:two']);
  });

  it('the interrupt got no answer and its turn is still on: sent again after a restart', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).emit(id, claude.text('working'));
    r.runner.hold('interrupt');
    interrupt(r, id);
    await r.settle();
    r.restart();
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'interrupt', 'interrupt']);
  });
});

describe('what interrupt does', () => {
  it('claude took the input and has not said a word: it interrupts the turn, which ends interrupted, not in error', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    device.emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ inTurn: false, interruptible: true });
    expect(interrupt(r, id)).toBe('turn');
    await r.settle();
    device.emit(id, claude.result({ inputs: [r.runner.inputId(id, 'one')], end: 'interrupted' }));
    await r.settle();
    expect(turnsOf(r.taken)).toMatchObject([{ outcome: 'interrupted', error: null }]);
  });

  it('only background tasks left: no command, background_only', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], background: 1 }));
    await r.settle();
    expect(r.sessions.get(id)?.interruptible).toBe(false);
    expect(interrupt(r, id)).toBe('background_only');
    await r.settle();
    expect(r.runner.of('interrupt')).toEqual([]);
  });

  it('idle, starting, ended: no command', async () => {
    const r = await rig();
    const id = await running(r);
    expect(interrupt(r, id)).toBe('idle');
    r.runner.hold('start');
    const starting = openSession(r);
    expect(interrupt(r, starting)).toBe('not_running');
    r.runner.device(DEVICE).emit(id, claude.ended('exited'));
    await r.settle();
    expect(interrupt(r, id)).toBe('not_running');
    await r.settle();
    expect(r.runner.of('interrupt')).toEqual([]);
  });
});

describe('blocked', () => {
  it('Claude paused: the start and the inputs wait, the stop and the interrupt go; they go on after', async () => {
    let halted = true;
    const r = await rig({ claudeBlocked: () => halted });
    const id = openSession(r, { observeGit: false });
    await r.tick(10_000);
    expect(r.runner.order(id)).toEqual([]);
    expect(r.sessions.blocked(id)).toBe('claude_halted');
    expect(r.sessions.deviceBlocked(DEVICE, 'claude')).toBe('claude_halted');
    expect(r.sessions.deviceBlocked(DEVICE, 'codex')).toBeNull();
    halted = false;
    await r.tick(1_000);
    r.runner.device(DEVICE).emit(id, claude.started());
    r.runner.device(DEVICE).emit(id, claude.text('working'));
    halted = true;
    sendInput(r, id, 'one');
    interrupt(r, id);
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start', 'interrupt']);
    halted = false;
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start', 'interrupt', 'send:one']);
  });

  it('the device offline: device_offline, nothing goes', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).disconnect();
    expect(r.sessions.blocked(id)).toBe('device_offline');
    sendInput(r, id, 'one');
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start']);
  });
});

describe('a request these sessions do not take', () => {
  it('is declined and recorded, also when the server restarts in between', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.request('req-1', 'AskUserQuestion', { questions: [] }));
    await r.settle();
    expect(r.declined).toEqual([{ agent: 'claude', requestId: 'req-1' }]);
    expect(r.runner.of('answer', id)).toMatchObject([
      { payload: { requestId: 'req-1', response: { behavior: 'deny' } } },
    ]);
    expect(r.sessions.items(id).items.find((item) => item.kind === 'request')).toMatchObject({ state: 'cancelled' });

    device.disconnect();
    device.emit(id, claude.request('req-2', 'ExitPlanMode', {}));
    r.restart({ connect: false });
    device.connect(r.sessions, { replay: false });
    device.replay();
    await r.settle();
    expect(r.runner.of('answer', id).map((command) => (command.payload as { requestId: string }).requestId)).toEqual([
      'req-1',
      'req-2',
    ]);
  });

  it('stored, not yet declined, then a restart: declined after it', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('answer', fail('dispatcher_offline'));
    r.runner.device(DEVICE).emit(id, claude.request('req-1'));
    await r.settle();
    r.restart();
    await r.settle();
    expect(r.runner.of('answer', id).map((command) => command.result?.ok)).toEqual([false, true]);
    expect(r.sessions.items(id).items.find((item) => item.kind === 'request')).toMatchObject({ state: 'cancelled' });
  });
});

describe('the caller’s transaction (K11) and close', () => {
  it('rolled back: nothing is sent, no session, no input', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).emit(id, claude.text('working'));
    await r.settle();
    let opened = '';
    expect(() =>
      r.db.transaction((tx) => {
        opened = r.sessions.open(tx, { owner: 'u', deviceId: DEVICE, cwd: '/tmp/x', agent: 'claude' });
        r.sessions.send(tx, id, 'never');
        r.sessions.interrupt(tx, id);
        r.sessions.stop(tx, id);
        throw new Error('the caller changed its mind');
      }),
    ).toThrow(/changed its mind/);
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start']);
    expect(r.runner.of('start', opened)).toEqual([]);
    expect(r.sessions.get(opened)).toBeUndefined();
    expect(r.sessions.items(id).items.filter((item) => item.kind === 'user_message')).toEqual([]);
  });

  it('after close, the results of commands still out change nothing', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.sessions.close();
    r.runner.pending('send')[0]!.resolve(fail('dispatcher_disconnected'));
    await r.settle();
    expect(r.sessions.input(id, input)?.delivery).toBe('sending');
  });
});

// Review R4: an interrupt that got no answer has no result; its intent stays, and after a server restart
// it goes again if its turn has not ended (the spec's table of intents).
describe('an interrupt without an answer', () => {
  const pending = (r: Rig, id: string) =>
    r.db.select({ pending: asSessions.interruptPending }).from(asSessions).where(eq(asSessions.id, id)).get()?.pending;

  async function inTurn(r: Rig): Promise<{ id: string; uuid: string }> {
    const id = await running(r);
    sendInput(r, id, 'one');
    await r.settle();
    const uuid = r.runner.inputId(id, 'one');
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(uuid), claude.text('working')]);
    await r.settle();
    return { id, uuid };
  }

  it('command_timeout: the intent stays; after a restart, the turn still on, it goes again', async () => {
    const r = await rig();
    const { id } = await inTurn(r);
    r.runner.next('interrupt', fail('command_timeout'));
    expect(interrupt(r, id)).toBe('turn');
    await r.settle();
    expect(pending(r, id)).toBe(true);
    await r.tick(10_000);
    expect(r.runner.of('interrupt', id)).toHaveLength(1);
    r.restart();
    await r.settle();
    expect(r.runner.of('interrupt', id)).toHaveLength(2);
  });

  it('dispatcher_disconnected: the intent stays; the turn ended meanwhile, it does not go again after a restart', async () => {
    const r = await rig();
    const { id, uuid } = await inTurn(r);
    r.runner.next('interrupt', fail('dispatcher_disconnected'));
    interrupt(r, id);
    await r.settle();
    expect(pending(r, id)).toBe(true);
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emit(id, claude.result({ inputs: [uuid], end: 'interrupted' }));
    r.restart();
    await r.settle();
    expect(turnsOf(r.taken)).toMatchObject([{ turn: 1, outcome: 'interrupted' }]);
    expect(r.runner.of('interrupt', id)).toHaveLength(1);
    expect(pending(r, id)).toBe(false);
  });
});

// Review R24: each call of interrupt that returns turn is an intent of its own and sends its command, also
// a second one in the same turn (the user trying again after no answer, or after an ok the agent went on).
// Each call's command goes once: no repeats after it, and after a restart the pending intent goes once.
describe('a second interrupt of the same turn', () => {
  const pending = (r: Rig, id: string) =>
    r.db.select({ pending: asSessions.interruptPending }).from(asSessions).where(eq(asSessions.id, id)).get()?.pending;

  async function inTurn(r: Rig): Promise<{ id: string; uuid: string }> {
    const id = await running(r);
    sendInput(r, id, 'one');
    await r.settle();
    const uuid = r.runner.inputId(id, 'one');
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(uuid), claude.text('working')]);
    await r.settle();
    return { id, uuid };
  }

  it('the first got no answer, the user tries again: the second goes out, its ok clears the intent', async () => {
    const r = await rig();
    const { id, uuid } = await inTurn(r);
    r.runner.next('interrupt', fail('command_timeout'));
    expect(interrupt(r, id)).toBe('turn');
    await r.settle();
    expect(interrupt(r, id)).toBe('turn');
    await r.settle();
    expect(r.runner.of('interrupt', id)).toHaveLength(2);
    expect(pending(r, id)).toBe(false);
    await r.tick(10_000);
    expect(r.runner.of('interrupt', id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.result({ inputs: [uuid], end: 'interrupted' }));
    await r.settle();
    expect(turnsOf(r.taken)).toMatchObject([{ turn: 1, outcome: 'interrupted' }]);
  });

  it('the first got its ok and the agent goes on: the second goes out too', async () => {
    const r = await rig();
    const { id } = await inTurn(r);
    expect(interrupt(r, id)).toBe('turn');
    await r.settle();
    expect(pending(r, id)).toBe(false);
    r.runner.device(DEVICE).emit(id, claude.text('still working'));
    await r.settle();
    expect(interrupt(r, id)).toBe('turn');
    await r.settle();
    await r.tick(5_000);
    expect(r.runner.of('interrupt', id)).toHaveLength(2);
    expect(pending(r, id)).toBe(false);
  });

  it('the first call’s ok comes after the second call: only the second’s answer clears the intent', async () => {
    const r = await rig();
    const { id } = await inTurn(r);
    r.runner.hold('interrupt');
    interrupt(r, id);
    await r.settle();
    interrupt(r, id);
    await r.settle();
    const [first, second] = r.runner.of('interrupt', id);
    expect(second).toBeDefined();
    first!.resolve();
    await r.settle();
    expect(pending(r, id)).toBe(true);
    second!.resolve();
    await r.settle();
    expect(pending(r, id)).toBe(false);
    expect(r.runner.of('interrupt', id)).toHaveLength(2);
  });

  it('two calls without an answer, then a restart with the turn still on: it goes once more, not once per call', async () => {
    const r = await rig();
    const { id } = await inTurn(r);
    r.runner.next('interrupt', fail('command_timeout'));
    r.runner.next('interrupt', fail('command_timeout'));
    interrupt(r, id);
    await r.settle();
    interrupt(r, id);
    await r.settle();
    expect(r.runner.of('interrupt', id)).toHaveLength(2);
    r.restart();
    await r.settle();
    await r.tick(10_000);
    expect(r.runner.of('interrupt', id)).toHaveLength(3);
    expect(pending(r, id)).toBe(false);
  });
});
