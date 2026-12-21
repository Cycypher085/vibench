import { expect, it } from '@vibench/test-kit';
import { briefRange, uniqueCall } from '../src/domain/coordinator-context.ts';
import { coordinatorProject, started } from './support/coordinator.ts';

it('reads only its own retained batch without changing read marks or duplicating delivery', async () => {
  const { server, host, project, user, dispatcher } = await coordinatorProject();
  const a = await host.create(project.id, user),
    b = await host.create(project.id, user);
  const root = '/api/coordinators/' + a;
  const input = '核对🙂'.repeat(9000);
  await server.api.post(root + '/messages', { text: input });
  const { sessionId: sid } = (await dispatcher.waitForCommand('session.start')).payload;
  await started(dispatcher, sid);
  await dispatcher.waitForCommand('session.send');
  const path = root + '/context/sessions/' + sid;
  expect(await server.api.get('/api/coordinators/' + b + '/context/sessions/' + sid)).toMatchObject({ status: 404 });
  expect(await server.api.get(path + '?before=bogus')).toMatchObject({ status: 400 });
  const page = await server.api.get(path);
  expect(page).toMatchObject({
    status: 200,
    body: { availability: 'available', brief: { state: 'none' }, first: { kind: 'input' } },
  });
  const first = (page.body as { first: { key: string } }).first;
  const record = await server.api.get(path + '/records/' + first.key);
  const last = await server.api.get(path + '?limit=1');
  const token = (last.body as { before: string }).before;
  expect(token).toBeTruthy();
  expect(await server.api.get(path + '?limit=1&before=' + token)).toMatchObject({ status: 200 });
  expect(await server.api.get(path + '?around=e99999-0')).toMatchObject({ status: 404 });
  expect(await server.api.get(path + '/records/e99999-0')).toMatchObject({ status: 404 });
  expect(await server.api.get(path + '/records/attempt')).toMatchObject({ status: 404 });
  expect(await server.api.get(path + '/records/' + first.key + '?cursor=1')).toMatchObject({ status: 400 });
  const { row, next } = record.body as { row: { text: string }; next: number };
  expect(next).toBeGreaterThan(0);
  const suffix = await server.api.get(path + '/records/' + first.key + '?cursor=' + next);
  expect(row.text + (suffix.body as { row: { text: string } }).row.text).toContain(input);
  expect(await server.api.get(path + '/records/system?cursor=' + next)).toMatchObject({ status: 400 });
  expect(dispatcher.commandsNamed('session.send')).toHaveLength(1);
});

it('splits only the single whole recorded batch and preserves original whitespace', () => {
  const batch = '  Batch sent at\n用户🙂 ',
    prefix = ' \n## Task\nBatch sent at\n ',
    body = prefix + '\n\n' + batch + '\n\nalready executed';
  const check = (text: string, via = 'replace', recorded = text) =>
    briefRange(text, [{ via, text: recorded, batch }], true);
  expect(check(body)).toEqual({ state: 'confirmed', end: prefix.length });
  expect(check(batch, 'deliver')).toEqual({ state: 'none' });
  for (const x of [
    check(body + '\n\n' + batch),
    check(body, 'replace', body.trim()),
    briefRange(body, [], true),
    briefRange(body, [{ via: 'replace', text: body, batch }], false),
  ])
    expect(x.state).toBe('unknown');
});
it('never picks an adjacent call when identical invocations overlap', () => {
  const a = { x: 1, y: [' a ', 'b'] },
    b = { y: [' a ', 'b'], x: 1 };
  expect(uniqueCall(a, [b])).toBe(0);
  expect(uniqueCall(a, [a, b])).toBe(-1);
  expect(uniqueCall(a, [{ ...a, y: ['b', ' a '] }])).toBe(-1);
});
it('directory is read only and unknown session and malformed search fail closed', async () => {
  const { server, host, project, user, dispatcher } = await coordinatorProject();
  const path = '/api/coordinators/' + (await host.create(project.id, user)) + '/context';
  expect(await server.api.get(path)).toMatchObject({ status: 200, body: { sessions: [] } });
  expect(await server.api.get(path + '/sessions/not-here')).toMatchObject({ status: 404 });
  expect(await server.api.post(path + '/search', { query: 'secret', extra: 1 })).toMatchObject({ status: 400 });
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(0);
});
