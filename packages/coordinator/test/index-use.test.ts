import { StatementSync } from 'node:sqlite';
import { expect, it, vi } from '@vibench/test-kit';
import { scripted } from './support/world.ts';

/** The SQL run executes, each text once. */
function executedDuring(run: () => void): string[] {
  const texts = new Set<string>();
  const spies = (['all', 'get'] as const).map((method) => {
    const execute = StatementSync.prototype[method] as (...values: unknown[]) => unknown;
    return vi.spyOn(StatementSync.prototype, method).mockImplementation(function (
      this: StatementSync,
      ...values: unknown[]
    ) {
      texts.add(this.sourceSQL);
      return execute.apply(this, values);
    } as never);
  });
  try {
    run();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return [...texts];
}

// tick runs every second on the Server's only thread. What it looks for is next to nothing, and an index that holds
// only that is of use only when SQLite picks it for the query as it is sent.
it('每秒的检查只从索引里取要处理的条目，不把 Thread 读一遍', async () => {
  const w = await scripted({ clocks: [] });
  const id = w.create();
  w.say(id, 'hello');
  await w.settle();
  w.create();

  const plans = executedDuring(() => w.coordinators.tick())
    .filter((query) => query.includes('from "crd_entries"'))
    .map((query) => ({
      query,
      reads: w.client
        .prepare(`EXPLAIN QUERY PLAN ${query}`)
        .all()
        .map((row) => String(row.detail))
        .filter((detail) => / crd_entries\b/.test(detail)),
    }));

  // Held inputs and unchecked replies of all Coordinators; for an idle one what is held, unchecked and unsent.
  expect(plans).toHaveLength(5);
  for (const { query, reads } of plans)
    expect({ query, reads }).toEqual({
      query,
      reads: [expect.stringMatching(/^SEARCH crd_entries USING (COVERING )?INDEX crd_entries_(held|unsent|files) /)],
    });
});
