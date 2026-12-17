import { expect, it } from '@vibench/test-kit';
import { type CoordinatorTransaction, type CreateInput, type Tx, crdAttachments } from '../src/index.ts';
import { FakeDeviceFiles, FakeFiles } from './support/files.ts';
import { fc } from './support/property.ts';
import { DEFAULTS, scripted, seam } from './support/world.ts';

const input: CreateInput = {
  hostTag: 'test',
  createdBy: 'me',
  deviceId: 'mac',
  cwd: '/repo',
  routerMode: 'isolated',
  defaults: DEFAULTS,
};

function transaction<T>(db: Tx, write: (scope: CoordinatorTransaction) => T) {
  const effects: (() => void)[] = [];
  let value!: T;
  db.transaction((tx) => {
    value = write({ tx, afterCommit: (effect) => effects.push(effect) });
  });
  return { value, publish: () => effects.forEach((run) => run()) };
}

function rollback(db: Tx, write: (scope: CoordinatorTransaction) => void) {
  expect(() =>
    transaction(db, (scope) => {
      write(scope);
      throw new Error('host failed');
    }),
  ).toThrow('host failed');
}

it('rolls back creation, the first message and files without scheduling a look or notifying readers', async () => {
  const files = new FakeFiles();
  const deviceFiles = new FakeDeviceFiles();
  const w = await seam({ files, deviceFiles });
  const changes: string[] = [];
  w.coordinators.onChange((id) => changes.push(id));
  rollback(w.db, (scope) => {
    const id = w.coordinators.create(input, scope);
    const attachments = [files.keep(id, 'note.md', 'body')];
    expect(w.coordinators.say(id, 'hello', { ...scope, attachments })).toBe(1);
    expect(w.thread(id)).toHaveLength(1);
  });
  await w.settle();
  expect(w.coordinators.list()).toEqual([]);
  expect(w.db.select().from(crdAttachments).all()).toEqual([]);
  expect(changes).toEqual([]);
  expect(deviceFiles.calls).toEqual([]);
});

it('does not publish at savepoint release, then delivers held words exactly once', async () => {
  const files = new FakeFiles();
  const deviceFiles = new FakeDeviceFiles();
  const w = await seam({ files, deviceFiles });
  const changes: string[] = [];
  w.coordinators.onChange((id) => changes.push(id));
  const text = '@nobody  \n  {{a}}$&  ';
  const { value: id, publish } = transaction(w.db, (scope) => {
    const id = w.coordinators.create(input, scope);
    const attachments = [files.keep(id, 'a.md', 'body')];
    const seq = w.coordinators.say(id, text, { ...scope, attachments });
    expect(w.coordinators.entry(id, seq)).toMatchObject({ to: 'router', held: 'attachments', content: { text } });
    return id;
  });
  await w.settle();
  expect(changes).toEqual([]);
  expect(deviceFiles.calls).toEqual([]);
  expect(w.batches(id)).toEqual([]);
  publish();
  await w.settle();
  expect(changes).toContain(id);
  expect(deviceFiles.count('deliver')).toBe(1);
  expect(w.batches(id)).toHaveLength(1);
  expect(w.batches(id)[0]!.text).toContain(text);
});

it('keeps the delivery in flight when the host rolls back end', async () => {
  const files = new FakeFiles();
  const deviceFiles = new FakeDeviceFiles();
  const w = await seam({ files, deviceFiles });
  const id = w.create();
  deviceFiles.hold('deliver');
  w.coordinators.say(id, 'hello', { attachments: [files.keep(id, 'a.md', 'body')] });
  await w.settle();
  const changes: string[] = [];
  w.coordinators.onChange((id) => changes.push(id));
  rollback(w.db, (scope) => w.coordinators.end(id, undefined, scope));
  await w.settle();
  expect(deviceFiles.count('deliver')).toBe(1);
  expect(changes).toEqual([]);
  deviceFiles.release('deliver');
  await w.settle();
  expect(w.coordinator(id).status).toBe('open');
  expect(w.thread(id)).toHaveLength(1);
  expect(deviceFiles.count('deliver')).toBe(1);
  expect(w.batches(id)).toHaveLength(1);
});

it('rolls back session stops and replacement sessions together with the interrupted batch', async () => {
  const w = await seam();
  const id = w.create();
  w.say(id, 'start');
  await w.settle();
  await w.started(id);
  const sid = w.current(id);
  const changes: string[] = [];
  w.coordinators.onChange((id) => changes.push(id));
  rollback(w.db, (scope) => w.coordinators.end(id, 'system_upgrade', scope));
  await w.settle();
  expect(w.runner.of('stop', sid)).toHaveLength(0);
  expect(w.attempts(id)[0]!.endedAt).toBeNull();
  expect(changes).toEqual([]);
  const end = transaction(w.db, (scope) => w.coordinators.end(id, 'system_upgrade', scope));
  end.publish();
  await w.settle();
  expect(w.runner.of('stop', sid)).toHaveLength(1);
  expect(w.thread(id).at(-1)).toMatchObject({ ...end.value, content: { cause: 'system_upgrade' } });
  changes.length = 0;
  rollback(w.db, (scope) => w.coordinators.reopen(id, scope));
  await w.settle();
  expect(w.coordinator(id).status).toBe('ended');
  expect(w.routerSessions(id)).toHaveLength(1);
  expect(w.attempts(id)).toHaveLength(1);
  expect(changes).toEqual([]);
  const reopen = transaction(w.db, (scope) => w.coordinators.reopen(id, scope));
  reopen.publish();
  await w.settle();
  expect(w.thread(id).at(-1)).toMatchObject({ ...reopen.value, content: { event: 'coordinator_reopened' } });
  expect(w.attempts(id)[1]).toMatchObject({ batch: 1, via: 'replace' });
  expect(w.thread(id).filter((e) => e.kind === 'user.message')).toHaveLength(1);
});

it('publishes a scripted retry only on commit and never retries a completed batch', async () => {
  const w = await scripted();
  const id = w.create();
  w.say(id, 'start');
  await w.settle();
  w.coordinators.end(id);
  rollback(w.db, (scope) => w.coordinators.reopen(id, scope));
  expect(w.router.sent).toHaveLength(1);
  transaction(w.db, (scope) => w.coordinators.reopen(id, scope)).publish();
  expect(w.router.sent).toHaveLength(2);
  w.router.play({}, w.router.sent[1]!);
  await w.settle();
  const end = w.coordinators.end(id);
  expect(end).toEqual({ seq: w.thread(id).at(-1)!.seq, at: w.clock.now().toISOString() });
  w.clock.advance(250);
  const reopen = w.coordinators.reopen(id);
  expect(reopen).toEqual({ seq: end.seq + 1, at: w.clock.now().toISOString() });
  await w.settle();
  expect(w.router.sent).toHaveLength(2);
});

it('protects a normalized initial title from the first Router status and still allows renaming', async () => {
  const w = await scripted();
  const id = w.create({ title: ' \r\nTitle\r\nline\u0085two\u2028three\u2029' + '🦊'.repeat(100) });
  const title = 'Title line two three ' + '🦊'.repeat(59);
  expect(w.coordinator(id)).toMatchObject({ title, titleSetBy: 'user' });
  w.say(id, 'start');
  await w.settle();
  const result = w.call(w.router.sent[0]!, 'write_status', { title: 'Other', goal: 'g', summary: 's', next: 'n' });
  expect(result.ok).toBe(true);
  expect(w.coordinator(id).title).toBe(title);
  w.coordinators.rename(id, 'New');
  expect(w.coordinator(id).title).toBe('New');
  expect(w.coordinator(w.create())).toMatchObject({ title: null, titleSetBy: null });
});

it('initial titles always fit the existing rename rules or stay unset', async () => {
  const w = await scripted();
  const part = fc.oneof(
    fc.string({ unit: 'binary' }),
    fc.constantFrom('\r', '\n', '\u0085', '\u2028', '\u2029', '🦊'.repeat(81)),
  );
  fc.assert(
    fc.property(fc.array(part, { maxLength: 10 }), (parts) => {
      const raw = parts.join('');
      const id = w.create({ title: raw });
      const { title, titleSetBy } = w.coordinator(id);
      if (!raw.replace(/\u0085/g, '').trim()) {
        expect([title, titleSetBy]).toEqual([null, null]);
        return;
      }
      expect(titleSetBy).toBe('user');
      expect(title).toBeTruthy();
      expect(Array.from(title!).length).toBeLessThanOrEqual(80);
      w.coordinators.rename(id, title!);
      expect(w.coordinator(id).title).toBe(title);
    }),
  );
});
