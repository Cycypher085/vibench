import { expect, it } from '@vibench/test-kit';
import { directWorld, NAME } from './support/direct.ts';

it('archives a taken-over Worker and wakes the idle Router exactly once without a tick or another message', async () => {
  const t = await directWorld();
  const { w, id } = t;
  const c = w.coordinators;
  c.setWorkerDisplay(id, NAME, { pinned: true, color: 'teal' });
  t.take();
  t.speak('Private note only');
  await t.reply('Private reply only');
  const before = t.attempts();
  const seq = c.archiveWorker(id, NAME);
  expect(t.worker()).toMatchObject({ status: 'archived', pinnedAt: null, color: 'teal', takeover: null });
  expect(t.entry(seq)).toMatchObject({
    kind: 'system.event',
    from: 'system',
    to: 'router',
    expects: 'act',
    links: [NAME],
    content: { event: 'worker_archived', worker: NAME },
  });
  expect(() => c.archiveWorker(id, NAME)).toThrow(/archived/);
  await w.settle();
  expect(t.attempts()).toBe(before + 1);
  const batch = w.batches(id).at(-1)!;
  expect(batch.text).toContain('The user archived Worker notes.');
  expect(batch.text).not.toContain('Private');
  expect(t.records('worker_archived')).toHaveLength(1);
  await t.answer();
  expect(t.attempts()).toBe(before + 1);
});

it('queues the remaining Task and Question references behind a busy Router', async () => {
  const t = await directWorld({ task: true });
  const { id, w } = t;
  w.say(id, 'Keep working');
  await w.settle();
  const before = t.attempts();
  expect(w.call(id, 'open_worker', { name: 'other', message: 'Help.', task: 'T1' }).ok).toBe(true);
  const question = {
    question: 'Which?',
    impact: 'Work waits.',
    options: [{ name: 'a' }, { name: 'b' }],
    recommend: 'a',
  };
  expect(w.call(id, 'ask_user', { for_worker: NAME, questions: [question] }).ok).toBe(true);
  const seq = w.coordinators.archiveWorker(id, NAME);
  expect(t.entry(seq).links).toEqual([NAME, 'T1', 'Q1']);
  expect(w.coordinators.questions(id)[0]?.status).toBe('open');
  await w.settle();
  expect(t.attempts()).toBe(before);
  await t.answer();
  expect(t.attempts()).toBe(before + 1);
  expect(w.batches(id).at(-1)!.text).toContain(
    'The user archived Worker notes. Check the remaining tasks and unresolved questions: T1, Q1.',
  );
});

it('closes the previous report interval even if the user later reactivates the same Worker', async () => {
  const t = await directWorld();
  const { w, id } = t;
  const at = t.entry(w.coordinators.archiveWorker(id, NAME)).at;
  await w.settle();
  await t.answer();
  w.clock.advance(10);
  t.sayIn('Continue.', { reactivate: true });
  const intervals = w.coordinators.workReport(id)!.workers[0]!.open;
  expect(intervals).toEqual([
    { from: expect.any(String), to: at },
    { from: expect.any(String), to: null },
  ]);
});

it('refuses to orphan an active Task and does not record or wake on failure', async () => {
  const t = await directWorld({ task: true });
  const before = t.attempts();
  const archive = (name: string) => t.w.coordinators.archiveWorker(t.id, name);
  expect(() => archive(NAME)).toThrow(/T1/);
  expect(() => archive('missing')).toThrow(/Worker/);
  await t.w.settle();
  expect(t.worker().status).toBe('active');
  expect(t.records('worker_archived')).toHaveLength(0);
  expect(t.attempts()).toBe(before);
});
