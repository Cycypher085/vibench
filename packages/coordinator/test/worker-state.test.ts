import { it, expect } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import type { SessionState, SessionWait } from '@vibench/sessions';
import { workerState, type WorkerStateFacts } from '../src/workers/state.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { seam } from './support/world.ts';
import { openWorker, messageWorker } from '../src/workers/registry.ts';
import { testCtx, workerInput } from './support/worker.ts';
import { insertEntry } from '../src/store.ts';

const empty: WorkerStateFacts = {
  status: 'running',
  dead: false,
  endReason: null,
  lastEnd: null,
  error: null,
  endedAt: null,
  recoveryFailed: null,
  busySince: null,
  quietSince: null,
  recovering: false,
  wait: null,
  usage: null,
};
const lastEnd = {
  stopRequested: false,
  runSeq: 1,
  at: 'end',
  wasWorking: true,
  backgroundTasks: 0,
  failed: [],
  handed: [],
  inHistory: [],
  queued: [],
};
const failed = { status: 'ended', endReason: 'failed', endedAt: 'end', lastEnd, error: { exitCode: 137 } } as const;
const recovery = { reason: 'start_failed', at: 'later', error: { code: 'bad' }, retryable: false, inputs: [] } as const;
const wait = (kind: SessionWait['kind']): SessionWait => ({
  kind,
  since: 'wait',
  until: null,
  manual: false,
  manualReason: null,
});
const cases: [string, Partial<WorkerStateFacts>, string, string, unknown][] = [
  [
    'dead start overrides wait',
    { ...failed, dead: true, wait: wait('device_offline') },
    'error',
    'end',
    { kind: 'start_failed', error: failed.error, returnsOnMessage: true },
  ],
  [
    'dead recovery',
    { ...failed, dead: true, recoveryFailed: { ...recovery, inputs: [] } },
    'error',
    'later',
    { kind: 'recovery_failed', error: recovery.error, returnsOnMessage: true },
  ],
  [
    'process failed before another message',
    failed,
    'error',
    'end',
    { kind: 'process_failed', returnsOnMessage: true, error: failed.error },
  ],
  [
    'user stop wins even with process failure',
    { ...failed, lastEnd: { ...lastEnd, stopRequested: true } },
    'idle',
    'end',
    null,
  ],
  ['past failure with live process', { ...failed, status: 'running', busySince: 'new' }, 'working', 'new', null],
  ['stopped with no failure', { ...failed, endReason: 'stopped' }, 'idle', 'end', null],
  ['past failure with recovery queued', { ...failed, recovering: true }, 'working', 'end', null],
  ...(['device_offline', 'claude_halted', 'usage_limit'] as const).map(
    (kind) =>
      [
        kind,
        { wait: wait(kind), busySince: 'busy', recovering: true },
        'waiting_system',
        'wait',
        { kind },
      ] as (typeof cases)[number],
  ),
  [
    'busy time wins over queued recovery and starting',
    { busySince: 'busy', status: 'starting', recovering: true, endedAt: 'end' },
    'working',
    'busy',
    null,
  ],
  ['starting without busy time', { status: 'starting' }, 'working', 'created', null],
  ['starting a new run after an end', { status: 'starting', endedAt: 'end' }, 'working', 'end', null],
  ['queued but not yet starting', { recovering: true, status: 'ended', endedAt: 'end' }, 'working', 'end', null],
  ['settled before release', { quietSince: 'quiet', endedAt: 'end' }, 'idle', 'quiet', null],
  [
    'retryable recovery failed',
    { recoveryFailed: { ...recovery, inputs: [], retryable: true }, endedAt: 'end' },
    'idle',
    'later',
    null,
  ],
  ['halted is history', { status: 'ended', endReason: 'halted', endedAt: 'end' }, 'idle', 'end', null],
  ['just created with no other time', {}, 'idle', 'created', null],
];
it.each(cases)('%s', (label, patch, state, since, reason) => {
  const actual = workerState({ ...empty, ...patch }, 'created');
  expect(actual).toMatchObject({ state, since, reason });
});
it('returns the usage plan and original recovery error', () => {
  const usage: SessionState['usage'] = {
    phase: 'waiting',
    hitAt: 'hit',
    resetsAt: 'reset',
    window: null,
    continueAt: null,
    manualReason: 'beyond_horizon',
    rearms: 0,
    turn: 1,
  };
  expect(
    workerState(
      { ...empty, usage, wait: { ...wait('usage_limit'), manual: true, manualReason: 'beyond_horizon' } },
      'created',
    ).reason,
  ).toMatchObject({ kind: 'usage_limit', resetsAt: 'reset', manual: true, manualReason: 'beyond_horizon' });
});
async function liveWorker() {
  // No wait check: the fake device's own clock starts at midnight, ten hours before the world's, so its background
  // tasks look ten hours old.
  const w = await seam({ waitCheckMs: 86_400_000 }, new ScriptedRouter()),
    id = w.create(),
    created = w.clock.now().toISOString();
  const entry = () =>
    insertEntry(w.db, id, {
      at: w.clock.now().toISOString(),
      kind: 'router.call',
      from: 'router',
      to: null,
      expects: null,
      content: {},
      links: [],
      source: null,
      sessionId: null,
      turn: null,
      byAttempt: null,
      byBatch: null,
    });
  const { sessionId } = w.db.transaction((tx) =>
    openWorker(testCtx(w), tx, id, { name: 'builder', message: 'go' }, entry(), workerInput),
  );
  const state = () => workerState(w.sessions.get(sessionId)!, created);
  const send = () =>
    w.db.transaction((tx) =>
      messageWorker(testCtx(w), tx, id, { name: 'builder', message: 'back' }, entry(), workerInput.message),
    );
  await w.settle();
  return { w, id, sessionId, created, state, send };
}
it('keeps the working interval through input delivery, turns, background work and settling', async () => {
  const { w, id, sessionId, created, state } = await liveWorker();
  const working = () => expect(state()).toMatchObject({ state: 'working', since: created });
  working();
  await w.tick(50);
  await w.started(id, { sessionId });
  working();
  w.device.emit(sessionId, claude.text('working'));
  await w.settle();
  working();
  await w.turn(id, { sessionId, background: 1 });
  await w.tick(10000);
  working();
  w.device.emit(sessionId, claude.background(0));
  await w.settle();
  const quiet = w.clock.now().toISOString();
  await w.tick(1);
  working();
  await w.tick(10000);
  expect(state()).toMatchObject({ state: 'idle', since: quiet });
});
it('accepts new input after runtime failure, and dates an unarchived stop from the end', async () => {
  const { w, id, sessionId, state, send } = await liveWorker();
  await w.started(id, { sessionId });
  await w.tick(2000);
  w.device.fail(sessionId);
  await w.settle();
  expect(state().state).toBe('error');
  send();
  expect(state().state).toBe('working');
  await w.settle();
  await w.started(id, { sessionId });
  await w.tick(3000);
  w.db.transaction((tx) => w.sessions.stop(tx, sessionId));
  await w.settle();
  w.device.emit(sessionId, claude.ended('stopped'));
  await w.settle();
  expect(state()).toMatchObject({ state: 'idle', since: w.clock.now().toISOString() });
});
