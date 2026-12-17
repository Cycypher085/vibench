import { expect, it } from '@vibench/test-kit';
import { ProxyWorld } from './support/proxy.ts';

it('rolls back notifications along with commands on an existing replica, even after savepoint release', async () => {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  const id = w.open();
  await w.settle();
  w.started(id);
  await w.settle();
  const changes: string[] = [];
  w.proxy.onChange((change) => changes.push(change.sessionId));
  const before = w.commandRows(id);
  const sent = w.commands.length;
  expect(() =>
    w.server.db.transaction((tx) => {
      tx.transaction((inner) => {
        w.proxy.send(inner, id, 'discard');
        w.proxy.configure(inner, id, { afterHalt: 'wait' });
        w.proxy.stop(inner, id);
      });
      throw new Error('rollback');
    }),
  ).toThrow('rollback');
  await w.settle();
  expect(w.commandRows(id)).toEqual(before);
  expect(w.commands).toHaveLength(sent);
  expect(changes).toEqual([]);
  w.stop(id);
  await w.settle();
  expect(changes).toContain(id);
  expect(w.commands.slice(sent).map((c) => c.name)).toEqual(['sessions.stop']);
});

it('publishes only a committed stop folded into an unsent open', async () => {
  const w = await ProxyWorld.create();
  const id = w.open();
  await w.settle();
  const changes: string[] = [];
  w.proxy.onChange((change) => changes.push(change.sessionId));
  expect(() =>
    w.server.db.transaction((tx) => {
      w.proxy.stop(tx, id);
      throw new Error('rollback');
    }),
  ).toThrow('rollback');
  await w.settle();
  expect(w.commandRows(id)[0]!.payload.stop).toBeUndefined();
  expect(changes).toEqual([]);
  w.stop(id);
  await w.settle();
  expect(w.commandRows(id)[0]!.payload.stop).toBe(true);
  expect(changes).toEqual([id]);
});

it('does not replay a rolled-back change when the same input key is immediately retried', async () => {
  const w = await ProxyWorld.create();
  const id = w.open();
  await w.settle();
  const changes: string[] = [];
  w.proxy.onChange((change) => changes.push(change.sessionId));
  expect(() =>
    w.server.db.transaction((tx) => {
      w.proxy.send(tx, id, 'discard', { inputId: 'retry' });
      throw new Error('rollback');
    }),
  ).toThrow('rollback');
  w.send(id, 'keep', 'retry');
  await w.settle();
  expect(changes).toEqual([id]);
});
