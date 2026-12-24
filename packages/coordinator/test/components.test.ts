import { describe, expect, it } from '@vibench/test-kit';
import { workRefusalText } from '@vibench/prompts';
import { memoryDb } from './support/db.ts';
import { createTask, dropTask, setTaskStatus, taskRow, allTasks, taskNotes } from '../src/components/tasks.ts';
import { openFlag, updateFlag, flagRow } from '../src/components/flags.ts';
import { crdEntries } from '../src/schema.ts';
import { insertEntry } from '../src/store.ts';
import { fc, runs } from './support/property.ts';

const stamp = { entry: 1, at: 'now', by: 'router' };
async function board() {
  const { db } = await memoryDb();
  insertEntry(db, 'c', {
    kind: 'user.message',
    from: 'user',
    to: 'router',
    expects: 'reply',
    at: 'now',
    links: [],
    content: { text: 'yes' },
    source: null,
    sessionId: null,
    turn: null,
    byBatch: null,
    byAttempt: null,
  });
  const task = (parent?: number, dependsOn: number[] = []) =>
    createTask(db, 'c', { title: 'title', content: 'whole', parent, dependsOn, ...stamp }).n;
  return { db, task };
}
describe('Task transitions', () => {
  it('requires local approval only for done and still cascades drops for unfinished Tasks', async () => {
    const { db, task } = await board();
    task();
    task(undefined, [1]);
    const set = (patch: Parameters<typeof setTaskStatus>[3]) => setTaskStatus(db, 'c', 1, patch, 'later');
    for (const patch of [
      {},
      { status: 'done' },
      { status: 'done', approvalEntry: 2 },
      { status: 'submitted', approvalEntry: 1 },
    ] as const)
      expect(() => set(patch)).toThrow();
    expect(set({ status: 'submitted' })).toEqual([2]);
    expect(set({ status: 'done', approvalEntry: 1 })).toEqual([]);
    expect(() => dropTask(db, 'c', 1, null, 'later')).toThrow('completed_task');
    const child = task(2);
    expect(dropTask(db, 'c', 2, 'changed', 'later').map((r) => r.n)).toEqual([2, child]);
    expect(() => task(2)).toThrow('missing_task');
    expect(() => task(undefined, [child])).toThrow('missing_task');
    expect(() => setTaskStatus(db, 'c', 2, { note: 'x' }, 'later')).toThrow('missing_task');
    expect(() => dropTask(db, 'c', 2, null, 'later')).toThrow('missing_task');
  });
  it('freezes the settled Task and its notes while allowing a replay and a dependent Task', async () => {
    const { db, task } = await board();
    task();
    const sample = db.select().from(crdEntries).get()!;
    const anotherApproval = insertEntry(db, 'c', { ...sample, kind: 'user.answer' });
    setTaskStatus(db, 'c', 1, { status: 'done', approvalEntry: 1, note: 'final note' }, 'settled');
    const settled = taskRow(db, 'c', 1);
    const set = (patch: Parameters<typeof setTaskStatus>[3]) => setTaskStatus(db, 'c', 1, patch, 'later');

    expect(set({ status: 'done', approvalEntry: 1 })).toEqual([]);
    for (const patch of [
      { status: 'submitted' },
      { status: 'done', approvalEntry: anotherApproval },
      { status: 'done', approvalEntry: 1, note: 'duplicate or changed note' },
      { note: 'late note' },
    ] as const) {
      expect(() => set(patch)).toThrow('completed_task');
    }
    expect(taskRow(db, 'c', 1)).toEqual(settled);
    expect(taskNotes(db, 'c', 1, 2).map((note) => note.text)).toEqual(['final note']);
    const followUp = task(undefined, [1]);
    expect(taskRow(db, 'c', followUp)?.dependsOn).toEqual([1]);
  });
  it('matches an independent reachability model and ready-set model on generated DAGs and transitions', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ parent: fc.nat(20), dep: fc.nat(20), done: fc.boolean() }), {
          minLength: 2,
          maxLength: 20,
        }),
        fc.array(fc.tuple(fc.nat(20), fc.constantFrom('done', 'submitted', 'dropped')), {
          minLength: 1,
          maxLength: 40,
        }),
        async (nodes, ops) => {
          const { db, task } = await board();
          const graph = nodes.map((node, i) => ({ p: node.parent % (i + 1), d: node.dep % (i + 1), status: 'todo' }));
          graph.forEach(({ p, d }) => task(p || undefined, d ? [d] : []));
          const ready = () =>
            graph.flatMap((g, i) =>
              g.status === 'todo' && (!g.d || ['submitted', 'done'].includes(graph[g.d - 1]!.status)) ? [i + 1] : [],
            );
          for (const [pick, status] of [
            ...nodes.flatMap((node, i) => (node.done ? [[i, 'done'] as const] : [])),
            ...ops,
          ]) {
            const i = pick % nodes.length;
            const g = graph[i]!;
            const before = ready();
            if (status === 'dropped') {
              if (['done', 'dropped'].includes(g.status)) {
                expect(() => dropTask(db, 'c', i + 1, null, 'now')).toThrow();
                continue;
              }
              const cleared = new Set<number>();
              function visit(n: number) {
                const v = graph[n - 1]!;
                if (cleared.has(n) || v.status === 'done' || v.status === 'dropped') return;
                cleared.add(n);
                v.status = 'dropped';
                graph.forEach((child, j) => {
                  if (child.p === n || child.d === n) visit(j + 1);
                });
              }
              visit(i + 1);
              expect(
                dropTask(db, 'c', i + 1, null, 'now')
                  .map((r) => r.n)
                  .sort((a, b) => a - b),
              ).toEqual([...cleared].sort((a, b) => a - b));
            } else {
              const set = () =>
                setTaskStatus(db, 'c', i + 1, { status, approvalEntry: status === 'done' ? 1 : undefined }, 'now');
              if (g.status === 'dropped' || (g.status === 'done' && status !== 'done')) {
                expect(set).toThrow();
                continue;
              }
              g.status = status;
              expect(set()).toEqual(ready().filter((n) => !before.includes(n)));
            }
            expect(allTasks(db, 'c').map((t) => [t.status, t.approvalEntry])).toEqual(
              graph.map((v) => [v.status, v.status === 'done' ? 1 : null]),
            );
          }
        },
      ),
      { numRuns: runs(35) },
    );
  });
});
it('tracks when a Flag began blocking and freezes a closed Flag', async () => {
  const { db, task } = await board();
  task();
  openFlag(db, 'c', { ...stamp, title: 'f', impact: 'blocked', blocking: false, links: ['T1'] });
  let entry = 10;
  const set = (patch: Parameters<typeof updateFlag>[3], at: string) => updateFlag(db, 'c', 1, patch, at, ++entry);
  expect(() => set({}, 't')).toThrow();
  set({ blocking: true }, 'a');
  set({ impact: 'new', state: 'checking', blocking: true }, 'b');
  expect(flagRow(db, 'c', 1)).toMatchObject({ impact: 'new', state: 'checking', blockingSince: 'a' });
  set({ blocking: false }, 'c');
  expect(flagRow(db, 'c', 1)?.blockingSince).toBeNull();
  set({ blocking: true }, 'd');
  set({ status: 'closed' }, 'e');
  expect(flagRow(db, 'c', 1)).toMatchObject({ statusSince: 'e', blocking: false, blockingSince: null });
  expect(() => set({ state: 'late' }, 'f')).toThrow();
});
it('accepts a local worker reply but rejects a router reply and a foreign approval', async () => {
  const { db, task } = await board();
  task();
  const sample = db.select().from(crdEntries).get()!;
  const router = insertEntry(db, 'c', { ...sample, kind: 'router.turn_end' });
  const worker = insertEntry(db, 'c', { ...sample, kind: 'worker.turn_end' });
  let foreign = 0;
  while (foreign <= worker) foreign = insertEntry(db, 'elsewhere', { ...sample, kind: 'user.answer' });
  const approve = (n: number) => setTaskStatus(db, 'c', 1, { status: 'done', approvalEntry: n }, 'later');
  for (const n of [router, foreign]) expect(() => approve(n)).toThrow('invalid_approval');
  expect(workRefusalText({ kind: 'invalid_approval' })).toBe(
    'Choose a user message, user answer, or Worker reply as approval. If the work has no approval yet, arrange independent verification before marking it done. Ask the user only when no Worker can check it independently.',
  );
  approve(worker);
  expect(taskRow(db, 'c', 1)?.approvalEntry).toBe(worker);
});
