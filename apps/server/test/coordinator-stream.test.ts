import type { ItemPage, ItemWithDetail, PushEvent } from '@vibench/http';
import { expect, it, onTestFinished } from '@vibench/test-kit';
import { coordinatorProject, started } from './support/coordinator.ts';
import { startTestServer } from './support/harness.ts';
import { openStream } from './support/stream.ts';

it('merges Coordinator changes at the trailing edge and scopes committed item changes to the actual session', async () => {
  const pending = new Set<() => void>();
  function flush() {
    for (const callback of [...pending]) {
      pending.delete(callback);
      callback();
    }
  }
  const server = await startTestServer({}, undefined, {
    coordinatorPushSchedule: (callback: () => void) => {
      pending.add(callback);
      return () => {
        pending.delete(callback);
      };
    },
  });
  const { dispatcher, coordinators, host, project, user } = await coordinatorProject(server);
  const id = await host.create(project.id, user);
  await host.create(project.id, user);
  expect(pending.size).toBe(2);
  flush();
  const path = `/api/coordinators/${id}`;
  await server.api.post(`${path}/messages`, { text: 'Open a Worker' });
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  await dispatcher.waitForCommand('session.send');
  expect(
    coordinators.callTool({ coordinatorId: id, sessionId: router }, 'open_worker', {
      name: 'builder',
      message: 'Read the test file',
    }).ok,
  ).toBe(true);
  const worker = (await dispatcher.waitForCommand('session.start', 1)).payload.sessionId;
  await started(dispatcher, worker);
  await dispatcher.waitForCommand('session.send', 1);
  flush();

  const subscribed = await openStream(server, `?sessionId=${worker}`);
  onTestFinished(() => subscribed.close());
  const unrelated = await openStream(server, `?sessionId=${router}`);
  onTestFinished(() => unrelated.close());
  const first = (await server.api.patch(path, { title: 'First name' })).body;
  const second = (await server.api.patch(path, { title: 'Latest name' })).body;
  expect(pending.size).toBe(1);
  const use = dispatcher.emit('event.session.message.assistant', { sessionId: worker });
  await dispatcher.waitForAck(worker, use.seq);
  const created: Extract<PushEvent, { type: 'session.item.created' }> = await subscribed.waitForEvent(
    'session.item.created', (event) => event.item.kind === 'tool_call',
  );
  expect(created.item.turn).toBe(1);
  expect(created.item).not.toHaveProperty('detail');
  expect(pending.size).toBe(1);
  flush();
  const initial = await unrelated.waitForEvent('coordinator.updated');
  expect(initial.summary.title).toBe('Latest name');
  expect(initial.rev).toBeGreaterThan(second.rev);
  expect(second.rev).toBeGreaterThan(first.rev);
  expect(unrelated.events.filter((event) => event.type.startsWith('session.item.'))).toEqual([]);
  expect(created.sessionId).toBe(worker);
  expect((await server.api.get<ItemPage>(`/api/sessions/${worker}/items`)).body.items).toContainEqual(created.item);

  const result = dispatcher.emitMessage(worker, {
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'private result' }] },
  });
  await dispatcher.waitForAck(worker, result.seq);
  const updated: Extract<PushEvent, { type: 'session.item.updated' }> = await subscribed.waitForEvent(
    'session.item.updated', (event) => event.item.id === created.item.id,
  );
  expect(updated.item).toMatchObject({ state: 'done', turn: 1 });
  expect(updated.item).not.toHaveProperty('detail');
  expect(updated.sessionId).toBe(worker);
  expect(JSON.stringify(updated.item)).not.toContain('private result');
  const detail = await server.api.get<{ item: ItemWithDetail }>(`/api/sessions/${worker}/items/${created.item.id}`);
  expect(detail).toMatchObject({
    status: 200,
    body: { item: { ...updated.item, detail: { result: { text: 'private result', truncated: false } } } },
  });
  expect(pending.size).toBe(1);
  flush();
  const same = await unrelated.waitForEvent('coordinator.updated', (event) => event.rev > initial.rev);
  expect(same.summary).toEqual(initial.summary);
  expect(await subscribed.waitForEvent('coordinator.updated', (event) => event.rev === same.rev)).toEqual(same);
  expect(unrelated.events.filter((event) => event.type.startsWith('session.item.'))).toEqual([]);
  expect(unrelated.events.filter((event) => event.type === 'coordinator.updated')).toHaveLength(2);

  await server.api.patch(path, { title: 'Queued at shutdown' });
  expect(pending.size).toBe(1);
  await server.close();
  expect(pending.size).toBe(0);
});
