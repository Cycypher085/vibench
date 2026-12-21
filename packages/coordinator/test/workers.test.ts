import { asSessions } from '@vibench/sessions';
import { claude } from '@vibench/sessions/testing';
import { expect, it } from '@vibench/test-kit';
import { fc } from './support/property.ts';
import {
  validName,
  chooseAgent,
  archiveWorker,
  openWorker,
  messageWorker,
  isCurrent,
} from '../src/workers/registry.ts';
import { createTask, taskWorkers, taskRow } from '../src/components/tasks.ts';
import { crdAssignments, crdWorkerSessions } from '../src/schema.ts';
import { seam } from './support/world.ts';
import { insertEntry } from '../src/store.ts';
import { testCtx, workerInput } from './support/worker.ts';
it('matches the worker name grammar', () => {
  const legal = (s: string) =>
    s.length > 0 &&
    s.length <= 32 &&
    'abcdefghijklmnopqrstuvwxyz'.includes(s[0]!) &&
    [...s].every((c) => 'abcdefghijklmnopqrstuvwxyz0123456789-'.includes(c)) &&
    !s.endsWith('-') &&
    !['user', 'system', 'router'].includes(s) &&
    !(s.length > 1 && [...s.slice(1)].every((c) => '0123456789'.includes(c)));
  fc.assert(
    fc.property(
      fc.oneof(
        fc.string(),
        fc.stringMatching(/^[a-z0-9-]{1,35}$/),
        fc.constantFrom('user', 'system', 'router', 'x1', 'xyz\n'),
      ),
      (s) => {
        expect(validName(s)).toBe(legal(s));
      },
    ),
  );
});
it('selects defaults and validates exactly the known catalog of the chosen agent', () => {
  const base = { agent: 'claude', model: 'c', effort: 'high' } as const;
  const known = { claude: { c: ['high'], d: ['low'] }, codex: false } as const;
  // With no model selected, the harness chooses it: only an effort unknown to every model is invalid.
  expect(chooseAgent({ ...base, model: null, effort: null }, { effort: 'low' }, known)).toEqual({
    agent: 'claude',
    model: null,
    effort: 'low',
    provider: 'subscription',
  });
  expect(chooseAgent(base, {}, known)).toEqual({ ...base, provider: 'subscription' });
  expect(chooseAgent(base, { model: 'd' }, known)).toMatchObject({ model: 'd', effort: null });
  expect(chooseAgent(base, { agent: 'codex' }, {})).toEqual({
    agent: 'codex',
    model: null,
    effort: null,
    provider: null,
  });
  expect(chooseAgent(base, { agent: 'codex', model: 'anything' }, { claude: false })).toMatchObject({
    model: 'anything',
  });
  expect(() => chooseAgent(base, { model: 'z' }, known)).toThrow(
    expect.objectContaining({ reason: { kind: 'unknown_model', choices: ['c', 'd'] } }),
  );
  expect(() => chooseAgent(base, { effort: 'no' }, known)).toThrow(
    expect.objectContaining({ reason: expect.objectContaining({ choices: expect.arrayContaining(['high']) }) }),
  );
  expect(() => chooseAgent(base, { agent: 'codex' }, known)).toThrow(
    expect.objectContaining({ reason: { kind: 'unavailable_agent', choices: ['claude'] } }),
  );
  expect(chooseAgent(base, { role: 'advisor', agent: 'codex' }, {}).agent).toBe('codex');
});
it('inherits the Claude role Provider and accepts the Router tool override', () => {
  const role = { agent: 'claude', model: 'c', effort: 'low', provider: 'api' } as const;
  const fallback = { ...role, provider: 'subscription' } as const;
  const codexRole = { agent: 'codex', model: 'c', effort: 'high' } as const;
  expect(chooseAgent(role, {}, {})).toMatchObject({ provider: 'api' });
  expect(chooseAgent(role, { provider: 'subscription' }, {})).toMatchObject({ provider: 'subscription', effort: null });
  expect(chooseAgent(codexRole, { agent: 'claude' }, {}, role)).toMatchObject({ provider: 'api' });
  expect(chooseAgent(codexRole, { agent: 'claude' }, {}, fallback)).toMatchObject({ provider: 'subscription' });
});
it('opens, registers and delivers atomically, queues both follow-ups on one assignment, archives permanently', async () => {
  const w = await seam(),
    id = w.create(),
    at = w.clock.now().toISOString();
  const entry = () =>
    insertEntry(w.db, id, {
      kind: 'router.call',
      from: 'router',
      to: null,
      expects: null,
      at,
      links: [],
      content: {},
      source: null,
      sessionId: null,
      turn: null,
      byBatch: null,
      byAttempt: null,
    });
  const task = createTask(w.db, id, { title: 't', content: 'task body', at, entry: entry(), by: 'router' }).n;
  const opts = { name: 'checker', message: 'go', task };
  const open = (patch: Partial<typeof opts> & { cwd?: string } = {}) =>
    w.db.transaction((tx) => openWorker(testCtx(w), tx, id, { ...opts, ...patch }, entry(), workerInput));
  for (const patch of [{ name: 'x1' }, { message: ' ' }, { cwd: 'relative' }, { task: 999 }])
    expect(() => open(patch)).toThrow();
  expect(() =>
    w.db.transaction((tx) => {
      openWorker(testCtx(w), tx, id, opts, entry(), workerInput);
      throw Error('rollback');
    }),
  ).toThrow('rollback');
  expect(w.db.select().from(crdWorkerSessions).all()).toEqual([]);
  await w.settle();
  expect.soft(w.db.select({ id: asSessions.id }).from(asSessions).all()).toEqual([]);
  expect.soft(w.runner.of('start')).toHaveLength(0);
  const { sessionId, inputId: item } = open();
  expect(isCurrent(w.db, id, 'checker', sessionId)).toBe(true);
  expect(w.sessions.input(sessionId, item!)?.origin).toBe('coordinator_first_input');
  expect(taskRow(w.db, id, task)?.status).toBe('doing');
  expect(() => open()).toThrow(/name/i);
  await w.settle();
  await w.started(id, { sessionId });
  const send = () => {
    const sent = w.db.transaction((tx) => messageWorker(testCtx(w), tx, id, opts, entry(), workerInput.message));
    if ('refusal' in sent) throw new Error(sent.refusal.kind);
    return sent;
  };
  const first = send();
  expect(first.working).toBe(true);
  const queued = send();
  expect(queued.working).toBe(true);
  expect(queued.inputId).not.toBe(first.inputId);
  expect(w.db.select().from(crdAssignments).all()).toHaveLength(1);
  expect(taskWorkers(w.db, id, task)).toEqual(['checker']);
  open({ name: 'peer' });
  const archive = () => w.db.transaction((tx) => archiveWorker(w.host, tx, id, 'checker'));
  expect(archive()).toEqual([task]);
  await w.settle();
  expect(w.runner.of('stop', sessionId)).toHaveLength(1);
  const before = w.thread(id);
  w.device.emit(sessionId, claude.ended('stopped'));
  await w.settle();
  expect(w.sessions.input(sessionId, queued.inputId!)?.delivery).toBe('failed');
  expect(w.thread(id)).toEqual(before);
  expect(taskWorkers(w.db, id, task)).toEqual(['peer']);
  expect(isCurrent(w.db, id, 'checker', sessionId)).toBe(false);
  expect(() => open()).toThrow(/name/i);
  expect(send).toThrow(/archived/i);
  expect(archive).toThrow(/archived/i);
});
