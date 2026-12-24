import { StatementSync } from 'node:sqlite';
import { vi } from '@vibench/test-kit';

/**
 * The SQL of every statement executed while run does its work, in order, on any connection. Counted where they are
 * executed: the Server prepares a text once and runs it many times (src/db/statements.ts).
 */
export function executedDuring<T>(run: () => T): { result: T; sql: string[] } {
  const sql: string[] = [];
  const spies = (['all', 'get', 'run'] as const).map((method) => {
    const execute = StatementSync.prototype[method] as (...values: unknown[]) => unknown;
    return vi.spyOn(StatementSync.prototype, method).mockImplementation(function (
      this: StatementSync,
      ...values: unknown[]
    ) {
      sql.push(this.sourceSQL);
      return execute.apply(this, values);
    } as never);
  });
  try {
    return { result: run(), sql };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}
