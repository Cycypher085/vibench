import { fullOverview } from './support/overview.ts';
import type { CoordinatorDetailVNext, CoordinatorWorkerItemsResponseVNext, ItemPage } from '@vibench/http';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { expect, it } from '@vibench/test-kit';
import { coordinatorProject, started } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';

const root = '/api/coordinators';

it('limits UTF-8 Thread previews and keeps the full entry and all attempts readable', async () => {
  const { server, project, dispatcher, host, user } = await coordinatorProject();
  const id = await host.create(project.id, user);
  const path = `${root}/${id}`;
  const within = '🪵'.repeat(16380) + 'xxx\n';
  const text = '🪵'.repeat(16384) + '\nend';
  expect((await server.api.post(`${path}/messages`, { text })).status).toBe(201);
  await dispatcher.waitForCommand('session.start');
  const client = server.runtime.db.$client;
  const extend = client.prepare(`
    INSERT INTO crd_batch_attempts
      (coordinator_id, batch, n, router_session, via, text, started_at, ended_at, outcome, saw_turn_end)
    SELECT coordinator_id, batch, ?, router_session, via, text, started_at, started_at, 'failed', 0
    FROM crd_batch_attempts WHERE coordinator_id = ? AND batch = 1 AND n = 1
  `);
  for (let attempt = 2; attempt <= 12; attempt++) extend.run(attempt, id);
  expect((await server.api.post(`${path}/messages`, { text: within })).status).toBe(201);
  const page = (await server.api.get(`${path}/thread?after=0`)).body;
  const [preview, short] = page.entries;
  expect(preview).toMatchObject({ seq: 1, truncated: true, placement: { inBatch: 1 } });
  expect(Buffer.byteLength(JSON.stringify(preview.content))).toBeLessThanOrEqual(64 * 1024);
  expect(preview.content.text.length).toBeGreaterThan(0);
  expect(text.startsWith(preview.content.text)).toBe(true);
  expect(short).toMatchObject({ seq: 2, content: { text: within } });
  expect(short).not.toHaveProperty('truncated');
  expect(page.blocks[0]).toMatchObject({ n: 1, attemptCount: 12 });
  expect(page.blocks[0].attempts.map((a: { n: number }) => a.n)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const full = (await server.api.get(`${path}/thread/1`)).body;
  expect(full).toMatchObject({ entry: { seq: 1, content: { text } }, blocks: page.blocks });
  expect(full.rev).toBeGreaterThan(page.rev);
  expect(full.entry).not.toHaveProperty('truncated');
  const block = (await server.api.get(`${path}/blocks/1`)).body;
  expect(block.block).toEqual(page.blocks[0]);
  expect(block.attempts.map((a: { n: number }) => a.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

async function turn(dispatcher: FakeDispatcher, sessionId: string, events: NativeEvent[]) {
  for (const event of events) {
    const fixture = event.name === 'session.message' ? 'event.session.message.assistant' : `event.${event.name}`;
    const sent = dispatcher.emit(fixture, { sessionId, name: event.name, payload: event.payload } as never);
    await dispatcher.waitForAck(sessionId, sent.seq);
  }
}

it('creates, says, reads the attributed Thread and the Worker session, and continues by text', async () => {
  const { server, project, dispatcher } = await coordinatorProject();
  const created = await server.api.post<CoordinatorDetailVNext>(root, { projectId: project.id });
  expect(created).toMatchObject({
    status: 201,
    body: {
      rev: expect.any(Number),
      summary: { projectId: project.id, started: false, lastActivityAt: null },
      meta: { projectId: project.id, routerMode: 'isolated', defaults: { router: { agent: 'claude' } } },
      router: { state: 'idle', session: null, currentBlock: null, pending: { count: 0 } },
      tasks: [],
      lastSeq: null,
      stableSeq: null,
      readSeq: null,
      questions: [],
      reminders: [],
    },
  });
  const id = created.body.summary.id;
  const path = `${root}/${id}`;
  const initial = await fullOverview(server.api, path);
  expect(initial.status).toBe(200);
  expect(initial.body).toEqual({ ...created.body, rev: expect.any(Number) });
  const revisions = [created.body.rev, initial.body.rev];
  const text = '  Keep these edges\n';
  const sent = await server.api.post(`${path}/messages`, { text });
  expect(sent).toMatchObject({ status: 201, body: { entry: { seq: 1, content: { text }, session: null } } });
  revisions.push(sent.body.rev);
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  const first = (await dispatcher.waitForCommand('session.send')).payload;
  expect(first.text).toContain(text);
  const processing = (await server.api.get(`${path}/thread/1`)).body;
  expect(processing.entry.placement.inBatch).toBe(1);
  expect((await fullOverview(server.api, path)).body).toMatchObject({
    summary: { started: true, lastActivityAt: processing.entry.at },
    router: { state: 'processing', currentBlock: 1, session: { n: 1, id: router } },
  });
  expect((await server.api.get(`/api/sessions/${router}/items`)).body.items).toContainEqual(
    expect.objectContaining({ kind: 'user_message', origin: 'coordinator_batch', text: first.text }),
  );
  const mcp = server.anonymous();
  mcp.extraHeaders.Authorization = `Bearer ${server.runtime.agentSessions.sessions.credentialOf(router)}`;
  const call = (name: string, args: Record<string, unknown>) =>
    mcp.post(`/mcp/${id}/router`, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    });
  expect(
    await call('open_worker', { name: 'builder', message: 'Start the work\nSecond line stays in the Thread' }),
  ).toMatchObject({
    status: 200,
    body: { result: { isError: false } },
  });
  const worker = (await dispatcher.waitForCommand('session.start', 1)).payload.sessionId;
  await started(dispatcher, worker);
  const instruction = (await dispatcher.waitForCommand('session.send', 1)).payload;
  expect(instruction).toMatchObject({ sessionId: worker, text: expect.stringContaining('Start the work') });
  await turn(dispatcher, router, claude.turn({ inputs: [first.inputId!], reply: 'Uppercase or lowercase?' }));

  const detail = (await fullOverview(server.api, path)).body;
  expect(detail).toMatchObject({
    summary: { started: true, activeWorkerCount: 1, workingWorkerCount: 1 },
    lastSeq: 3,
    stableSeq: 3,
    router: { state: 'idle', currentBlock: null },
    workers: [{ name: 'builder', currentSession: { n: 1, id: worker } }],
    workerStates: [{ name: 'builder', lastMessage: { text: 'Start the work', seq: 2 } }],
  });
  revisions.push(detail.rev);
  const page = (await server.api.get(`${path}/thread?after=1&limit=1`)).body;
  expect(page).toMatchObject({
    entries: [
      {
        seq: 2,
        kind: 'router.call',
        session: { who: 'router', n: 1, id: router },
        placement: { byBatch: 1, byAttempt: 1, inBatch: null, held: null, heldDetail: null },
      },
    ],
    blocks: [
      {
        n: 1,
        state: 'done',
        inputs: { count: 1, firstSeq: 1, lastSeq: 1 },
        outputs: { count: 2, firstSeq: 2, lastSeq: 3 },
        replySeq: 3,
        attemptCount: 1,
      },
    ],
    hasBefore: true,
    hasAfter: true,
    lastSeq: 3,
    stableSeq: 3,
  });
  revisions.push(page.rev);
  const actual = `/api/sessions/${worker}/items`;
  const items = await server.api.get(actual);
  expect(items).toMatchObject({
    status: 200,
    body: {
      turnsBefore: 0,
      items: expect.arrayContaining([
        expect.objectContaining({
          sessionId: worker,
          kind: 'user_message',
          origin: 'coordinator_first_input',
          turn: null,
        }),
      ]),
    },
  });
  const item = items.body.items.find((candidate: { kind: string }) => candidate.kind === 'user_message');
  expect(await server.api.get(`${actual}/${item.id}`)).toMatchObject({ status: 200, body: { item } });

  expect((await server.api.post(`${path}/messages`, { text: '  Uppercase, please.\n' })).status).toBe(201);
  const answer = (await dispatcher.waitForCommand('session.send', 2)).payload;
  expect(answer).toMatchObject({ sessionId: router, text: expect.stringContaining('  Uppercase, please.\n') });
  expect(await call('message_worker', { name: 'builder', message: 'Use uppercase.' })).toMatchObject({
    status: 200,
    body: { result: { isError: false } },
  });
  await turn(dispatcher, worker, claude.turn({ inputs: [instruction.inputId!], reply: 'First step finished' }));
  const decision = (await dispatcher.waitForCommand('session.send', 3)).payload;
  expect(decision).toMatchObject({ sessionId: worker, text: expect.stringContaining('Use uppercase.') });
  expect((await server.api.get(actual)).body.items).toContainEqual(
    expect.objectContaining({ kind: 'user_message', origin: 'coordinator_router', text: decision.text }),
  );
  await turn(
    dispatcher,
    router,
    claude.turn({ inputs: [answer.inputId!], reply: 'Asked the builder to use uppercase' }),
  );
  await turn(dispatcher, worker, claude.turn({ inputs: [decision.inputId!], reply: 'RESULT IN UPPERCASE' }));
  const query = '?limit=2';
  const latest = await server.api.get<ItemPage>(`${actual}${query}`);
  expect(latest).toMatchObject({
    status: 200,
    body: {
      items: [
        { kind: 'assistant_text', turn: 2 },
        { kind: 'turn_end', turn: 2 },
      ],
      hasMore: true,
      turnsBefore: 1,
    },
  });
  const workerPage = await server.api.get<CoordinatorWorkerItemsResponseVNext>(`${path}/workers/builder/items${query}`);
  expect(workerPage.status).toBe(200);
  expect(workerPage.body).toEqual({ sessionId: worker, ...latest.body });
  const progress = (await dispatcher.waitForCommand('session.send', 4)).payload;
  expect(progress).toMatchObject({ sessionId: router, text: expect.stringContaining('First step finished') });
  await turn(dispatcher, router, claude.turn({ inputs: [progress.inputId!], reply: 'The first step is complete' }));
  const report = (await dispatcher.waitForCommand('session.send', 5)).payload;
  expect(report).toMatchObject({ sessionId: router, text: expect.stringContaining('RESULT IN UPPERCASE') });
  await turn(dispatcher, router, claude.turn({ inputs: [report.inputId!], reply: 'Finished in uppercase' }));
  const finished = (await server.api.get(`${path}/thread`)).body;
  expect(finished.entries).toContainEqual(
    expect.objectContaining({
      kind: 'worker.turn_end',
      session: { who: 'builder', n: 1, id: worker },
      content: expect.objectContaining({ reply: 'RESULT IN UPPERCASE' }),
    }),
  );
  expect(finished.entries.at(-1)).toMatchObject({
    kind: 'router.turn_end',
    content: { reply: 'Finished in uppercase' },
  });
  expect(finished.stableSeq).toBe(finished.lastSeq);
  expect(revisions.slice(1).every((rev, i) => rev > revisions[i]!)).toBe(true);
});

it('keeps empty lifecycle history unstarted and checks lifecycle and lookup errors', async () => {
  const { server, project, host, user } = await coordinatorProject();
  const id = await host.create(project.id, user);
  const path = `${root}/${id}`;
  const denied = (status: number, code: string) => ({ status, body: { error: { code } } });
  expect(await server.api.post(`${path}/reopen`)).toMatchObject(denied(409, 'coordinator_not_ended'));
  expect(await server.api.post(`${path}/end`, { extra: true })).toMatchObject(denied(400, 'invalid_request'));
  expect(await server.api.patch(path, { title: 'abc\ndef' })).toMatchObject(denied(400, 'invalid_request'));
  expect(await server.api.patch(path, { title: ` ${'🪵'.repeat(80)} ` })).toMatchObject({
    status: 200,
    body: {
      summary: { title: '🪵'.repeat(80) },
      meta: { titleSetBy: 'user' },
    },
  });
  expect(await server.api.post(`${path}/end`)).toMatchObject({
    status: 200,
    body: {
      summary: { state: 'ended', started: false, endedAt: expect.any(String), attentionCount: 0 },
    },
  });
  for (const response of [
    await server.api.post(`${path}/end`),
    await server.api.post(`${path}/router/retry`),
    await server.api.patch(path, { title: 'ended' }),
    await server.api.post(`${path}/messages`, { text: 'ended' }),
  ])
    expect(response).toMatchObject(denied(409, 'coordinator_ended'));
  expect(await server.api.get(`${path}/thread/1`)).toMatchObject({
    status: 200,
    body: {
      entry: { kind: 'system.event', content: { event: 'coordinator_ended' } },
      blocks: [],
    },
  });
  expect(await server.api.get(`${path}/thread/2`)).toMatchObject(denied(404, 'entry_not_found'));
  expect(await server.api.get(`${path}/blocks/1`)).toMatchObject(denied(404, 'not_found'));
  expect(await server.api.post(`${path}/reopen`)).toMatchObject({
    status: 200,
    body: {
      summary: { state: 'open', started: false, endedAt: null, lastActivityAt: expect.any(String) },
    },
  });
  const reopened = (await server.api.get(`${path}/thread/2`)).body;
  expect(reopened.entry).toMatchObject({ kind: 'system.event', content: { event: 'coordinator_reopened' } });
  expect((await server.api.get(`${path}/thread/1`)).body.entry.at <= reopened.entry.at).toBe(true);
  expect((await fullOverview(server.api, path)).body.summary.lastActivityAt).toBe(reopened.entry.at);
  expect(await server.api.get(`${path}/thread?after=2`)).toMatchObject({
    body: {
      entries: [],
      hasBefore: true,
      hasAfter: false,
      lastSeq: 2,
      stableSeq: 2,
    },
  });
  expect(await server.api.get(`${path}/thread?before=1`)).toMatchObject({
    body: {
      entries: [],
      hasBefore: false,
      hasAfter: true,
    },
  });
  expect(await server.api.get(root)).toMatchObject({
    status: 200,
    body: {
      coordinators: [{ id, state: 'open', started: false }],
    },
  });
});
