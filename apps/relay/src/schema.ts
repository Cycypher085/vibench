import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const hosts = sqliteTable('hosts', {
  id: text().primaryKey(), credentialHash: text().notNull(), note: text().notNull(), joinedAt: text().notNull(),
  revokedAt: text(), lastSeenAt: text(), bytesUp: integer().notNull().default(0), bytesDown: integer().notNull().default(0),
});
export const invites = sqliteTable('invites', {
  id: text().primaryKey(), tokenHash: text().notNull().unique(), note: text().notNull(), createdAt: text().notNull(),
  expiresAt: text().notNull(), usedAt: text(), revokedAt: text(), hostId: text().references(() => hosts.id),
});
