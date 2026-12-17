import { fullOverview } from './support/overview.ts';
import type { CoordinatorEntryCommandResponse, CoordinatorThreadPageVNext } from '@vibench/http';
import { expect, it } from '@vibench/test-kit';
import { coordinatorProject, started } from './support/coordinator.ts';

// POST /api/coordinators/:id/messages/:seq/cancel (API 121): the user's words the Router or a Worker was not
// given yet. The rules are packages/coordinator's (test/cancel.test.ts); here the route's answers.

const root = '/api/coordinators';
const error = (status: number, code: string) => ({ status, body: { error: { code } } });

async function setup() {
  const { server, dispatcher, project, host, user } = await coordinatorProject();
  const id = await host.create(project.id, user);
  const path = `${root}/${id}`;
  const say = async (text: string) =>
    (await server.api.post<CoordinatorEntryCommandResponse>(`${path}/messages`, { text })).body.entry.seq;
  const cancel = (seq: number | string, body: unknown = {}) =>
    server.api.post<CoordinatorEntryCommandResponse>(`${path}/messages/${seq}/cancel`, body);
  // The Router is on the first words: what is said from here on waits.
  const first = await say('Start.');
  await started(dispatcher, (await dispatcher.waitForCommand('session.start')).payload.sessionId);
  await dispatcher.waitForCommand('session.send');
  return { server, id, path, say, cancel, first };
}

it('cancels words waiting for the Router, once however often asked, and the reads show them as cancelled', async () => {
  const { server, path, say, cancel } = await setup();
  const kept = await say('Keep.');
  const gone = await say('  Not this.\n');
  const detail = async () => (await fullOverview(server.api, path)).body;
  expect((await detail()).router.pending).toMatchObject({ count: 2 });
  const placement = {
    inBatch: null,
    byBatch: null,
    byAttempt: null,
    held: 'dropped',
    heldDetail: { kind: 'cancelled', at: expect.any(String) },
  };
  const answer = await cancel(gone);
  expect(answer).toMatchObject({
    status: 200,
    body: {
      rev: expect.any(Number),
      entry: { seq: gone, kind: 'user.message', content: { text: '  Not this.\n' }, placement },
    },
  });
  const again = await cancel(gone);
  expect(again.status).toBe(200);
  expect(again.body.entry).toEqual(answer.body.entry);
  const { entries } = (await server.api.get<CoordinatorThreadPageVNext>(`${path}/thread`)).body;
  expect(entries.find((entry) => entry.seq === gone)).toEqual(answer.body.entry);
  expect(entries.find((entry) => entry.seq === kept)?.placement.held).toBeNull();
  expect((await detail()).router.pending).toMatchObject({ count: 1 });
  const previous = await say('/recap');
  expect((await detail()).recap).toMatchObject({
    last: { seq: kept, text: 'Keep.', after: 2 },
    earlier: [{ text: 'Start.' }],
    previous: { seq: previous },
  });
  expect((await server.api.get<CoordinatorThreadPageVNext>(`${path}/thread`)).body.entries.at(-1)?.content).toEqual({
    text: '/recap',
    recap: true,
  });
});

it('says too late, not found, ended and invalid apart', async () => {
  const { server, path, say, cancel, first } = await setup();
  expect(await cancel(first)).toMatchObject(error(409, 'coordinator_message_already_sent'));
  expect(await cancel(9_999)).toMatchObject(error(404, 'entry_not_found'));
  for (const seq of ['0', 'x']) expect(await cancel(seq)).toMatchObject(error(400, 'invalid_request'));
  expect(await cancel(first, { force: true })).toMatchObject(error(400, 'invalid_request'));
  expect(await server.api.post(`${root}/crd_missing/messages/1/cancel`, {})).toMatchObject(error(404, 'not_found'));
  const waiting = await say('Waiting.');
  expect((await server.api.post(`${path}/end`, {})).status).toBe(200);
  expect(await cancel(waiting)).toMatchObject(error(409, 'coordinator_ended'));
  const { entries } = (await server.api.get<CoordinatorThreadPageVNext>(`${path}/thread`)).body;
  // A record of the system is not the user's words, and the ended Coordinator is said first.
  const record = entries.find((entry) => entry.kind === 'system.event')!;
  expect((await server.api.post(`${path}/reopen`, {})).status).toBe(200);
  expect(await cancel(record.seq)).toMatchObject(error(404, 'entry_not_found'));
});

it('is for the login only, like saying them', async () => {
  const { server, path, say, cancel } = await setup();
  const seq = await say('Mine.');
  const nobody = server.anonymous();
  for (const url of [`${path}/messages`, `${path}/messages/${seq}/cancel`])
    expect(await nobody.post(url, {})).toMatchObject(error(401, 'unauthorized'));
  const cli = server.anonymous();
  const { userCode, deviceCode } = (await cli.post('/api/cli/authorizations', { name: 'Bench' })).body;
  await server.api.post(`/api/cli/authorizations/${userCode}/approve`, { permission: 'start' });
  const { token } = (await cli.post('/api/cli/authorizations/token', { deviceCode })).body;
  cli.extraHeaders.Authorization = `Bearer ${token}`;
  for (const url of [`${path}/messages`, `${path}/messages/${seq}/cancel`])
    expect(await cli.post(url, {})).toMatchObject(error(403, 'client_not_allowed'));
  expect((await cancel(seq)).status).toBe(200);
});
