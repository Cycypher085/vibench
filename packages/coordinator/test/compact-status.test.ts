import { expect, it } from '@vibench/test-kit';
import { boardStatus, listBoard } from '../src/board.ts';
import { makeCtx } from '../src/context.ts';
import { insertTask } from '../src/store.ts';
import { scripted } from './support/world.ts';

it('keeps open tasks and the latest 20 done or dropped by time then number in Status only', async () => {
  const w = await scripted();
  const id = w.create();
  const ctx = makeCtx(w.host);
  const at = w.clock.now().toISOString();
  for (let n = 1; n <= 50; n++) {
    insertTask(w.db, {
      coordinatorId: id,
      n,
      title: 'Task ' + n,
      content: '',
      parent: null,
      dependsOn: [],
      status: n <= 2 ? 'todo' : n % 2 ? 'done' : 'dropped',
      statusSince: n === 3 ? '2099-01-01' : at,
      createdBy: 'router',
      createdEntry: 1,
      approvalEntry: null,
      droppedReason: null,
      createdAt: at,
      updatedAt: at,
      checkCount: 0,
      checkAt: null,
      checkMutedUntil: null,
      checkMuteReason: null,
    });
  }
  for (const worker of [true, false]) {
    const status = boardStatus(ctx, w.db, w.coordinator(id), worker);
    expect(status.text).toContain('The latest 20 of 48 finished Tasks. list tasks shows all.');
    expect(status.ids.sort()).toEqual(
      ['T1', 'T2', 'T3', ...Array.from({ length: 19 }, (_, i) => 'T' + (32 + i))].sort(),
    );
  }
  expect(listBoard(ctx, w.db, id, 'tasks').links).toHaveLength(50);
});
