import { describe, expect, it } from '@vibench/test-kit';
import { SESSION_IMAGES_MAX } from '@vibench/protocol';
import { FakeDeviceFiles, FakeFiles } from './support/files.ts';
import { seam } from './support/world.ts';

// 9b「附件」and「审阅之后」(kb/plans/coordinator/coordinator-interactions.md): the user's words with
// attachments are held until the files are on the device; held words keep what comes after them back,
// dropped ones do not; a delivery that comes back late writes nothing twice.

async function world() {
  const device = new FakeDeviceFiles();
  const files = new FakeFiles();
  const w = await seam({ deviceFiles: device, files });
  const id = w.create();
  const attach = (name: string, text = 'bytes of ' + name) => files.keep(id, name, text);
  const sent = () =>
    w
      .batches(id)
      .map((b) => b.text)
      .join('\n');
  const entry = (seq: number) => w.thread(id).find((e) => e.seq === seq)!;
  return { w, id, device, files, attach, sent, entry };
}

describe('the user’s words with attachments', () => {
  it('sends native images once in reference order across messages and keeps path-only fallbacks', async () => {
    const { w, id, attach, device } = await world();
    const shot = (name: string) => ({ ...attach(name), width: 580, height: 310 });
    device.hold('deliver');
    w.coordinators.say(id, '  ![[b.png]] ![[a.png]] ![[b.png]]  ', {
      attachments: [shot('a.png'), shot('b.png'), attach('unknown.png'), attach('notes.md')],
    });
    w.coordinators.say(id, '', {
      attachments: [shot('c.png'), { ...shot('wide.png'), width: 8001 }, { ...shot('big.png'), size: 4 * 1024 * 1024 }],
    });
    await w.settle();
    device.release('deliver');
    await w.settle();
    await w.started(id);
    const path = (i: number, name: string) => `/att/${id}/cfl_${i}/${name}`;
    const images = [path(2, 'b.png'), path(1, 'a.png'), path(5, 'c.png')].map((path) => ({ path, mime: 'image/png' }));
    expect(w.runner.of('send', w.current(id)).map((c) => c.payload)).toMatchObject([{ images }]);
    const text = w.inputs(id)[0]!.text;
    expect(text).toContain(
      `  [Image #1: ${images[0]!.path}] [Image #2: ${images[1]!.path}] [Image #1: ${images[0]!.path}]  `,
    );
    expect(text).toContain(`[Image #3: ${images[2]!.path}]`);
    expect(text).toContain(`[Image: ${path(3, 'unknown.png')}]`);
    expect(text).toContain(`[File: ${path(4, 'notes.md')}]`);
    expect(text).toContain(`[Image: ${path(6, 'wide.png')}]`);
    expect(text).toContain(`[Image: ${path(7, 'big.png')}]`);
    await w.turn(id, { end: 'error' });
    w.coordinators.switchRouterSession(id, 'user');
    await w.settle();
    await w.started(id);
    expect(w.runner.of('send', w.current(id))[0]?.payload).toMatchObject({ images });
  });

  it('starts a new batch before an entire message would exceed the image limit', async () => {
    const { w, id, attach } = await world();
    w.say(id, 'start');
    await w.settle();
    await w.started(id);
    const add = (text: string, count: number) =>
      w.coordinators.say(id, text, {
        attachments: Array.from({ length: count }, (_, n) => ({ ...attach(text + n + '.png'), width: 50, height: 50 })),
      });
    add('first', SESSION_IMAGES_MAX - 1);
    add('next', 2);
    await w.settle();
    await w.turn(id);
    const sent = () => w.runner.of('send', w.current(id)).at(-1)!.payload;
    expect(sent()).toMatchObject({
      images: expect.arrayContaining([expect.objectContaining({ path: expect.stringContaining('first0.png') })]),
    });
    expect(w.inputs(id).at(-1)!.text).not.toContain('next0.png');
    await w.turn(id);
    expect(sent()).toMatchObject({
      images: [{ path: expect.stringContaining('next0.png') }, { path: expect.stringContaining('next1.png') }],
    });
    expect(w.inputs(id).at(-1)!.text).toContain('[Image #1:');
    await w.turn(id);
    w.say(id, 'no attachment [Image: /fake.png]');
    await w.settle();
    expect(sent()).not.toHaveProperty('images');
  });

  it('are held, delivered after the commit, then sent with each placeholder as the path on the device', async () => {
    const t = await world();
    t.device.hold('deliver');
    const seq = t.w.coordinators.say(t.id, 'Look at ![[shot.png]] please', {
      attachments: [t.attach('shot.png'), t.attach('notes.md')],
    });
    expect(t.entry(seq)).toMatchObject({ held: 'attachments', content: { text: 'Look at ![[shot.png]] please' } });
    await t.w.settle();
    expect(t.w.batches(t.id)).toEqual([]);
    expect(t.device.calls).toEqual([{ kind: 'deliver', scope: t.id, files: ['cfl_1', 'cfl_2'] }]);
    t.device.release('deliver');
    await t.w.settle();
    expect(t.entry(seq).held).toBeNull();
    expect(t.sent()).toContain(`Look at [Image: /att/${t.id}/cfl_1/shot.png] please`);
    expect(t.sent()).toContain(`/att/${t.id}/cfl_2/notes.md`);
    // The record keeps the user's words; the Thread shows the names when the words are blank.
    expect(t.entry(seq).content.text).toBe('Look at ![[shot.png]] please');
  });

  it('blank words with attachments: the list line names the files', async () => {
    const t = await world();
    const seq = t.w.coordinators.say(t.id, '', { attachments: [t.attach('a.png'), t.attach('b.md')] });
    await t.w.settle();
    const list = t.w.call(t.id, 'list', { what: 'entries' });
    expect(list.ok && list.text).toContain(`${seq} USER: a.png, b.md`);
  });

  it('held words keep the words after them back; offline is tried again by tick', async () => {
    const t = await world();
    t.device.fail('deliver', 'dispatcher_offline');
    const held = t.w.coordinators.say(t.id, 'with a file', { attachments: [t.attach('a.md')] });
    await t.w.settle();
    t.w.say(t.id, 'and after');
    await t.w.settle();
    expect(t.w.batches(t.id)).toEqual([]);
    expect(t.entry(held)).toMatchObject({
      held: 'attachments',
      heldDetail: { kind: 'retrying', code: 'dispatcher_offline', tries: 1 },
    });
    await t.w.tick(1_000);
    expect(t.device.count('deliver')).toBe(1);
    await t.w.tick(10_000);
    expect(t.device.count('deliver')).toBe(2);
    expect(t.entry(held).held).toBeNull();
    const text = t.sent();
    expect(text.indexOf('with a file')).toBeGreaterThan(-1);
    expect(text.indexOf('with a file')).toBeLessThan(text.indexOf('and after'));
  });

  it('an explicit failure drops the words with a record for the user, and the words after go on', async () => {
    const t = await world();
    t.device.fail('deliver', 'invalid_request');
    const dropped = t.w.coordinators.say(t.id, 'with a file', { attachments: [t.attach('a.md')] });
    t.w.say(t.id, 'and after');
    await t.w.settle();
    expect(t.entry(dropped)).toMatchObject({
      held: 'dropped',
      heldDetail: { kind: 'attachments_failed', code: 'invalid_request' },
    });
    const event = t.w.thread(t.id).find((e) => e.kind === 'system.event')!;
    expect(event).toMatchObject({
      links: ['E:' + dropped],
      expects: null,
      content: { event: 'attachment_delivery_failed', entry: dropped, code: 'invalid_request', file: 'a.md' },
    });
    expect(t.sent()).toContain('and after');
    expect(t.sent()).not.toContain('with a file');
  });

  it('the first explicit failure after a timeout is tried again, not dropped', async () => {
    const t = await world();
    t.device.fail('deliver', 'command_timeout', 'invalid_request');
    const seq = t.w.coordinators.say(t.id, 'x', { attachments: [t.attach('a.md')] });
    await t.w.settle();
    await t.w.tick(10_000);
    expect(t.entry(seq)).toMatchObject({
      held: 'attachments',
      heldDetail: { kind: 'retrying', code: 'invalid_request', tries: 2 },
    });
    await t.w.tick(10_000);
    expect(t.entry(seq).held).toBeNull();
  });

  it('end and reopen while a delivery is out: the words go to the Router once', async () => {
    const t = await world();
    t.device.hold('deliver');
    const seq = t.w.coordinators.say(t.id, 'only once', { attachments: [t.attach('a.md')] });
    await t.w.settle();
    t.w.coordinators.end(t.id);
    t.w.coordinators.reopen(t.id);
    await t.w.settle();
    expect(t.device.count('deliver')).toBe(2);
    t.device.release('deliver');
    await t.w.settle();
    await t.w.tick(20_000);
    expect(t.entry(seq).held).toBeNull();
    expect(t.sent().split('only once').length - 1).toBe(1);
  });

  it('a delivery that throws does not keep the words held for good: tick tries again (S1)', async () => {
    const t = await world();
    t.device.throwNext('deliver');
    const seq = t.w.coordinators.say(t.id, 'still goes', { attachments: [t.attach('a.md')] });
    await t.w.settle();
    expect(t.entry(seq).held).toBe('attachments');
    await t.w.tick(10_000);
    expect(t.device.count('deliver')).toBe(2);
    expect(t.entry(seq).held).toBeNull();
    expect(t.sent()).toContain('still goes');
  });

  it('after a restart the held words are delivered again', async () => {
    const t = await world();
    t.device.hold('deliver');
    const seq = t.w.coordinators.say(t.id, 'kept', { attachments: [t.attach('a.md')] });
    await t.w.settle();
    t.w.restart();
    t.device.release('deliver');
    await t.w.settle();
    expect(t.device.count('deliver')).toBe(2);
    expect(t.entry(seq).held).toBeNull();
    expect(t.sent()).toContain('kept');
  });
});
