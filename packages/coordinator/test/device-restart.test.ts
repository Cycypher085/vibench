import { describe, expect, it } from '@vibench/test-kit';
import { type Seam, seam, type WorldOptions } from './support/world.ts';

// The device restarted: the first thing sent to a Router since says so, once. Before it, the Router only saw
// the device go and come back, and asked the user to stop processes that were gone. A start is known by the id the
// device's hello gives; which one a text was written under is kept with the attempt.

const BEFORE = { id: 'boot-1', at: '2026-11-17T08:19:00.000Z' };
const AFTER = { id: 'boot-2', at: '2026-12-01T10:04:03.186Z' };
const FACT =
  'The device restarted at 2026-12-01T10:04:03.186Z. Processes from before then are gone, and earlier readings of load, memory and disk are out of date.';

/** The device comes (back): its hello says which start it is on, then its sessions go on. */
async function comes(w: Seam, options: WorldOptions, boot: WorldOptions['boot']) {
  options.boot = boot;
  w.coordinators.deviceConnected('mac');
  w.device.connect(w.sessions);
  await w.settle();
  await w.tick(1_000);
}

/** A coordinator whose Router answered "hello" and is idle, on a device that said boot. */
async function idle(boot: WorldOptions['boot'] = BEFORE) {
  const options: WorldOptions = { boot };
  const w = await seam(options);
  const id = w.create();
  w.say(id, 'hello');
  await w.settle();
  await w.started(id);
  await w.turn(id, { reply: 'hi' });
  return { w, id, options };
}

/** Says it, lets the Router answer, and gives what it was sent. */
async function sent(w: Seam, id: string, text: string): Promise<string> {
  w.say(id, text);
  await w.settle();
  if (w.sessions.get(w.current(id))?.status !== 'running') await w.started(id);
  const { text: got } = w.inputs(id).at(-1)!;
  expect(got).toContain(text);
  await w.turn(id, { reply: 'done' });
  return got;
}

const facts = (texts: string[]) => texts.map((text) => text.split('The device restarted').length - 1);

describe('the device restarted', () => {
  it('a new batch says so after its entries, the next one does not', async () => {
    const { w, id, options } = await idle();
    w.device.crash();
    await comes(w, options, AFTER);
    const first = await sent(w, id, 'how is it going');
    expect(first).toBe(`${w.batches(id)[1]!.text}\n\n${FACT}`);
    expect(w.attempts(id)[1]!.text).toBe(first);
    expect(facts([await sent(w, id, 'and now'), ...w.batches(id).map((batch) => batch.text)])).toEqual([0, 0, 0, 0]);
  });

  it('a batch cut short by the restart says so when it is sent again, its own text as it was', async () => {
    const { w, id, options } = await idle();
    w.say(id, 'stop the test that ran away');
    await w.settle();
    const [, before] = w.batches(id);
    w.device.crash();
    await comes(w, options, AFTER);
    const [, first, second] = w.attempts(id);
    expect(first).toMatchObject({ batch: 2, n: 1, reason: 'session_lost', text: before!.text });
    expect(second).toMatchObject({ batch: 2, n: 2, via: 'replace' });
    expect(second!.text.endsWith(`${before!.text}\n\n${FACT}`)).toBe(true);
    expect(w.batches(id)[1]!.text).toBe(before!.text);

    // Again: the words of the batch go again, and the fact with them.
    await w.started(id);
    await w.turn(id, { end: 'error' });
    w.retry(id);
    await w.settle();
    expect(w.inputs(id).at(-1)!.text).toBe(`${before!.text}\n\n${FACT}`);
    await w.turn(id, { reply: 'done' });
    expect(facts([await sent(w, id, 'and now')])).toEqual([0]);
  });

  it('a batch written while the device was away, and not gone yet, says so as it goes', async () => {
    const { w, id, options } = await idle();
    w.device.crash();
    w.say(id, 'while away');
    await w.settle();
    expect(facts([w.attempts(id)[1]!.text])).toEqual([0]);
    await comes(w, options, AFTER);
    await w.started(id);
    const got = w.inputs(id).at(-1)!.text;
    expect(got).toBe(`${w.batches(id)[1]!.text}\n\n${FACT}`);
    expect(w.attempts(id)[1]!.text).toBe(got);
    await w.turn(id, { reply: 'done' });
    expect(facts([await sent(w, id, 'and now')])).toEqual([0]);
  });

  it('each Coordinator on the device is told once', async () => {
    const { w, id, options } = await idle();
    const other = w.create();
    await sent(w, other, 'the other one');
    w.device.crash();
    await comes(w, options, AFTER);
    expect(facts([await sent(w, id, 'one'), await sent(w, other, 'two')])).toEqual([1, 1]);
    expect(facts([await sent(w, id, 'three'), await sent(w, other, 'four')])).toEqual([0, 0]);
  });

  it('every restart is told, by its own time', async () => {
    const { w, id, options } = await idle();
    w.device.crash();
    await comes(w, options, AFTER);
    expect(await sent(w, id, 'one')).toContain(FACT);
    w.device.crash();
    await comes(w, options, { id: 'boot-3', at: '2026-12-01T12:00:00.000Z' });
    expect(await sent(w, id, 'two')).toContain('The device restarted at 2026-12-01T12:00:00.000Z.');
  });
});

describe('nothing is said when it did not, or when nobody knows', () => {
  it('the device only went and came back, its clock set anew or not', async () => {
    const { w, id, options } = await idle();
    w.device.disconnect();
    w.say(id, 'while away');
    await w.settle();
    await comes(w, options, { ...BEFORE, at: '2026-11-17T08:25:00.000Z' });
    await w.turn(id, { reply: 'done' });
    expect(facts([...w.attempts(id).map((attempt) => attempt.text), await sent(w, id, 'and now')])).toEqual([0, 0, 0]);
  });

  it('only the Dispatcher restarted, its processes gone', async () => {
    const { w, id, options } = await idle();
    w.say(id, 'cut short');
    await w.settle();
    w.device.crash();
    await comes(w, options, BEFORE);
    expect(w.attempts(id)).toHaveLength(3);
    expect(facts(w.attempts(id).map((attempt) => attempt.text))).toEqual([0, 0, 0]);
  });

  it('only the Server restarted', async () => {
    const { w, id } = await idle();
    w.restart();
    await w.settle();
    expect(facts([await sent(w, id, 'and now')])).toEqual([0]);
  });

  it('a Dispatcher that does not say; one that says so for the first time; then a restart is known', async () => {
    const { w, id, options } = await idle(undefined);
    w.device.crash();
    await comes(w, options, undefined);
    expect(facts([await sent(w, id, 'one')])).toEqual([0]);
    w.device.crash();
    await comes(w, options, BEFORE);
    expect(facts([await sent(w, id, 'two')])).toEqual([0]);
    w.device.crash();
    await comes(w, options, AFTER);
    expect(facts([await sent(w, id, 'three')])).toEqual([1]);
  });

  it('a Coordinator that was sent nothing before the restart', async () => {
    const { w, options } = await idle();
    w.device.crash();
    await comes(w, options, AFTER);
    const id = w.create();
    expect(facts([await sent(w, id, 'hello')])).toEqual([0]);
  });
});

it('the first batch of all, cut short by the restart, says so when it is sent again', async () => {
  const options: WorldOptions = { boot: BEFORE };
  const w = await seam(options);
  const id = w.create();
  w.say(id, 'hello');
  await w.settle();
  await w.started(id);
  w.device.crash();
  await comes(w, options, AFTER);
  expect(facts(w.attempts(id).map((attempt) => attempt.text))).toEqual([0, 1]);
});
