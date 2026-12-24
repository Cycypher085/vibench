import type { DatabaseSync, StatementSync } from 'node:sqlite';

/**
 * How many statements a connection keeps. A list of IDs makes a text of its own for every length, so the texts have no
 * natural end.
 */
const STATEMENTS_KEPT = 500;

/**
 * The connection for drizzle, with one prepared statement for each SQL text: drizzle prepares the text again at every
 * execution, which for short reads costs as much as the read. When there are too many, the one not used for the
 * longest goes.
 *
 * One statement can serve every execution because drizzle sets how rows come back (setReturnArrays) before each and
 * takes all rows before it returns: it has no `iterate`, so no execution is under way when another begins, in a nested
 * transaction either. Code that prepares statements of its own uses the connection itself (`db.$client`) and shares none.
 */
export function reuseStatements(client: DatabaseSync, keep = STATEMENTS_KEPT): Pick<DatabaseSync, 'prepare'> {
  const statements = new Map<string, StatementSync>();
  return {
    prepare(sql) {
      const statement = statements.get(sql) ?? client.prepare(sql);
      // A Map keeps the order in which keys were added: put in again, the text is the last used.
      statements.delete(sql);
      statements.set(sql, statement);
      if (statements.size > keep) statements.delete(statements.keys().next().value!);
      return statement;
    },
  };
}
