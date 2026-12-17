import { getColumns, getTableName, sql } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { Tx } from './host.ts';

/** Read-only inspectors can run before live has migrated. Keep Drizzle's JSON and boolean decoders
 * for present columns. Absent fields can be null even when the current schema requires a value. */
export function inspectionColumns<T extends SQLiteTable>(tx: Tx, table: T): T['_']['columns'] {
  const rows = tx.all<{ name: string }>(sql`select name from pragma_table_info(${getTableName(table)})`);
  const names = new Set(rows.map((row) => row.name));
  return Object.fromEntries(
    Object.entries(getColumns(table)).map(([key, column]) => [key, names.has(column.name) ? column : sql`null`]),
  ) as T['_']['columns'];
}
