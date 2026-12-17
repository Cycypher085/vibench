import { describe, expect, it } from '@vibench/test-kit';
import { routerBrief, workerBrief } from '../src/composer/brief.ts';
import { CoordinatorsError } from '../src/index.ts';
import { directWorld, NAME } from './support/direct.ts';
import { FakeDeviceFiles, FakeFiles } from './support/files.ts';
import { testCtx } from './support/worker.ts';

// The user cancels words the Router or the Worker has not been given yet
// (kb/docs/coordinator/foundation/08-thread.md「取消还没送出的话」): dropped with the reason cancelled, never
// sent, not there for the tools; what came after them goes on in its order.

async function world() {
  const device = new FakeDeviceFiles();
  const files = new FakeFiles();
  const t = await directWorld({ deviceFiles: device, files });
  const { w, id } = t;
  const file = (name = 'a.md') => [files.keep(id, name, 'bytes of ' + name)];
  const cancel = (seq: number) => w.coordinators.cancelMessage(id, seq);
  const say = (text: string, options = {}) => w.coordinators.say(id, text, options);
  /** The Router takes a batch and stays on it. */
  const busy = async () => {
    say('Keep the Router busy.');
    await w.settle();
    expect(w.coordinator(id).routerState).toBe('processing');
  };
  const batches = () =>
    w
      .batches(id)
      .map((batch) => batch.text)
      .join('\n');
  const workerInputs = () => w.inputs(id, t.session()).map((input) => input.text);
  const refusal = (seq: number) => {
    try {
      cancel(seq);
    } catch (error) {
      if (error instanceof CoordinatorsError) return [error.code, error.refusal];
      throw error;
    }
    return null;
  };
  return { ...t, device, file, cancel, say, busy, batches, workerInputs, refusal };
}

const cancelled = { held: 'dropped', heldDetail: { kind: 'cancelled' } };

describe('what can be cancelled', () => {
  it('words to the Router waiting for its next batch: the batch takes the others only', async () => {
    const t = await world();
    await t.busy();
    const kept = t.say('Keep this one.');
    const gone = t.say('Not this one.');
    await t.w.settle();
    expect(t.cancel(gone)).toBe(gone);
    expect(t.entry(gone)).toMatchObject({ ...cancelled, inBatch: null, content: { text: 'Not this one.' } });
    await t.answer();
    await t.answer();
    expect(t.entry(kept).inBatch).not.toBeNull();
    expect(t.entry(gone).inBatch).toBeNull();
    expect(t.batches()).toContain('Keep this one.');
    expect(t.batches()).not.toContain('Not this one.');
    const read = t.w.call(t.id, 'read', { id: 'E:' + gone });
    expect(read.ok).toBe(false);
    const list = t.w.call(t.id, 'list', { what: 'entries', limit: 100 });
    expect(list.ok && list.text).not.toContain('Not this one.');
    expect(list.ok && list.text).toContain('Keep this one.');
  });

  it.each([
    ['delivered', []],
    ['refused by the device', ['invalid_request']],
    ['to be tried again', ['dispatcher_offline']],
  ])('words whose files are on their way: nothing is written when they come back %s', async (_, errors) => {
    const t = await world();
    t.device.hold('deliver');
    t.device.fail('deliver', ...errors);
    const gone = t.say('With a file.', { attachments: t.file() });
    const after = t.say('After it.');
    await t.w.settle();
    t.cancel(gone);
    const before = t.entry(gone);
    t.device.release('deliver');
    await t.w.settle();
    await t.w.tick(20_000);
    expect(t.entry(gone)).toEqual(before);
    expect(t.device.count('deliver')).toBe(1);
    expect(t.records('attachment_delivery_failed')).toEqual([]);
    expect(t.entry(after).inBatch).not.toBeNull();
    expect(t.batches()).not.toContain('With a file.');
  });

  it('words to a Worker waiting for those before them: the rest and the hand back keep their order', async () => {
    const t = await world();
    t.device.hold('deliver');
    t.take();
    const first = t.speak('First, with a file.', { attachments: t.file() });
    const gone = t.speak('Second, cancelled.');
    const third = t.speak('Third.');
    const back = t.w.coordinators.handBack(t.id, NAME, true);
    const sent = t.workerInputs().length;
    await t.w.settle();
    expect([gone, third, back].map((seq) => t.entry(seq).held)).toEqual(['worker', 'worker', 'worker']);
    t.cancel(gone);
    await t.w.settle();
    expect(t.workerInputs().length).toBe(sent);
    t.device.release('deliver');
    await t.w.settle();
    expect([first, third, back].map((seq) => t.entry(seq).held)).toEqual([null, null, null]);
    expect(t.entry(gone)).toMatchObject({ ...cancelled, inputId: null });
    const inputs = t.workerInputs().slice(sent);
    expect(inputs).toHaveLength(3);
    expect(inputs[0]).toContain('First, with a file.');
    expect(inputs[1]).toBe('Third.');
  });

  it('the first words to a Worker, their files on the way: those behind go at once', async () => {
    const t = await world();
    t.device.hold('deliver');
    const gone = t.say(`@${NAME} with a file`, { attachments: t.file() });
    const next = t.say(`@${NAME} right behind`);
    await t.w.settle();
    expect(t.entry(next).held).toBe('worker');
    t.cancel(gone);
    await t.w.settle();
    expect(t.entry(next)).toMatchObject({ held: null, inputId: expect.any(String) });
    expect(t.workerInputs().at(-1)).toContain('right behind');
  });

  it('twice is one cancel: the time written first stays', async () => {
    const t = await world();
    await t.busy();
    const gone = t.say('Twice.');
    t.cancel(gone);
    const first = t.entry(gone);
    await t.w.tick(5_000);
    expect(t.cancel(gone)).toBe(gone);
    expect(t.entry(gone)).toEqual(first);
  });

  it('goes with the transaction it is called in: rolled back, the delivery goes on', async () => {
    const t = await world();
    t.device.hold('deliver');
    const seq = t.say('Still goes.', { attachments: t.file() });
    await t.w.settle();
    expect(() =>
      t.w.db.transaction((tx) => {
        t.w.coordinators.cancelMessage(t.id, seq, { tx, afterCommit: () => undefined });
        throw new Error('rolled back');
      }),
    ).toThrow('rolled back');
    t.device.release('deliver');
    await t.w.settle();
    expect(t.entry(seq).held).toBeNull();
    expect(t.batches()).toContain('Still goes.');
  });
});

describe('what cannot', () => {
  const SENT = ['not_allowed', 'message_already_sent'];

  it('words in the batch the Router is on, stopped on, or done with', async () => {
    const t = await world();
    await t.busy();
    const seq = t.thread().findLast((entry) => entry.kind === 'user.message')!.seq;
    expect(t.refusal(seq)).toEqual(SENT);
    t.router.play({ end: { failed: 'turn_error' } } as never, t.router.unplayed()[0]!);
    await t.w.settle();
    expect(t.w.coordinator(t.id).routerState).toBe('stopped');
    expect(t.refusal(seq)).toEqual(SENT);
    expect(t.entry(seq).held).toBeNull();
  });

  it('words already in the Worker’s session', async () => {
    const t = await world();
    const seq = t.say(`@${NAME} go on`);
    expect(t.entry(seq)).toMatchObject({ held: null, inputId: expect.any(String) });
    expect(t.refusal(seq)).toEqual(SENT);
  });

  it('a hand back waiting, a record of the system, and nothing at that number', async () => {
    const t = await world();
    t.device.hold('deliver');
    t.take();
    t.speak('With a file.', { attachments: t.file() });
    const back = t.w.coordinators.handBack(t.id, NAME, true);
    for (const seq of [back, t.records('taken_over')[0]!.seq, 9_999])
      expect(t.refusal(seq)).toEqual(['not_found', 'message_not_found']);
    expect(t.entry(back).held).toBe('worker');
  });

  it('words that were dropped already for another reason: it stays', async () => {
    const t = await world();
    t.device.fail('deliver', 'invalid_request');
    const seq = t.say('With a file.', { attachments: t.file() });
    await t.w.settle();
    expect(t.refusal(seq)).toEqual(['not_allowed', 'message_not_sent']);
    expect(t.entry(seq).heldDetail).toMatchObject({ kind: 'attachments_failed' });
  });

  it('anything of an ended Coordinator', async () => {
    const t = await world();
    await t.busy();
    const seq = t.say('Waiting.');
    t.w.coordinators.end(t.id);
    expect(t.refusal(seq)).toEqual(['not_allowed', 'coordinator_ended']);
    expect(t.entry(seq).held).toBeNull();
  });
});

describe('cancelled words count for nothing', () => {
  it('with only entries for reference left, the Router is not woken', async () => {
    const t = await world();
    await t.busy();
    const gone = t.say('The only one to answer.');
    t.take();
    t.release();
    const attempts = t.attempts();
    t.cancel(gone);
    await t.answer();
    await t.w.tick(60_000);
    expect(t.attempts()).toBe(attempts);
    expect(t.w.coordinator(t.id).routerState).toBe('idle');
  });

  it('the only words of a takeover cancelled: not talked yet', async () => {
    const t = await world();
    t.device.hold('deliver');
    t.take();
    const seq = t.speak('With a file.', { attachments: t.file() });
    expect(t.worker().takeover).toMatchObject({ talked: true });
    t.cancel(seq);
    expect(t.worker().takeover).toMatchObject({ talked: false });
  });

  it('what saying them did stays: the takeover and the Worker brought back', async () => {
    const t = await world();
    expect(t.w.call(t.id, 'archive_worker', { name: NAME }).ok).toBe(true);
    t.device.hold('deliver');
    const seq = t.speak('Back to work.', { reactivate: true, attachments: t.file() });
    expect(t.worker().status).toBe('active');
    t.cancel(seq);
    await t.w.settle();
    expect(t.worker().status).toBe('active');
    expect(t.records('worker_reactivated')).toHaveLength(1);
  });

  it('neither a retry, nor the brief of a new session of the Router or the Worker has them', async () => {
    const t = await world();
    await t.busy();
    const toRouter = t.say('qzx-router');
    t.device.hold('deliver');
    const toWorker = t.say(`@${NAME} qzx-worker`, { attachments: t.file() });
    t.cancel(toRouter);
    t.cancel(toWorker);
    t.router.play({ end: { failed: 'turn_error' } } as never, t.router.unplayed()[0]!);
    await t.w.settle();
    t.w.coordinators.switchRouterSession(t.id, 'user');
    await t.w.settle();
    expect(t.router.sent.at(-1)!.via).toBe('replace');
    const ctx = testCtx(t.w);
    const texts = [
      ...t.router.sent.map((sent) => sent.text),
      routerBrief(ctx, t.w.db, t.w.coordinator(t.id)),
      workerBrief(ctx, t.w.db, t.id, NAME, { suffix: 'x' }),
    ];
    for (const text of texts) expect(text).not.toContain('qzx');
  });
});
