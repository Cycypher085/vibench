import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const hosts = sqliteTable('hosts', {
  id: text().primaryKey(), credentialHash: text().notNull(), note: text().notNull(), joinedAt: text().notNull(),
  revokedAt: text(), lastSeenAt: text(), bytesUp: integer().notNull().default(0), bytesDown: integer().notNull().default(0),
});
export const hostMachines = sqliteTable('host_machines', {
  hostId: text().primaryKey().references(() => hosts.id),
  machineHash: text(),
  replacedBy: text().references(() => hosts.id),
  updatedAt: text().notNull(),
});
export const invites = sqliteTable('invites', {
  id: text().primaryKey(), tokenHash: text().notNull().unique(), note: text().notNull(), createdAt: text().notNull(),
  expiresAt: text().notNull(), usedAt: text(), revokedAt: text(), hostId: text().references(() => hosts.id),
});
export const members = sqliteTable('members', {
  id: text().primaryKey(),
  status: text({ enum: ['active', 'suspended'] }).notNull(),
  revision: integer().notNull(),
  currentGrantId: text(),
});
export const memberInvites = sqliteTable('member_invites', {
  grantId: text().primaryKey(),
  memberId: text()
    .notNull()
    .references(() => members.id),
  inviteId: text()
    .notNull()
    .unique()
    .references(() => invites.id),
  revision: integer().notNull(),
});
export const memberEvents = sqliteTable('member_events', {
  id: integer().primaryKey(),
  memberId: text()
    .notNull()
    .references(() => members.id),
  revision: integer().notNull(),
  state: text({ enum: ['open', 'suspended', 'redeemed'] }).notNull(),
  action: text().notNull(),
  createdAt: text().notNull(),
  syncedAt: text(),
});
export const capacity = sqliteTable('capacity', {
  id: integer().primaryKey(),
  hostLimit: integer().notNull(),
  updatedAt: text().notNull(),
});
export const capacityChanges = sqliteTable('capacity_changes', {
  id: integer().primaryKey(),
  fromLimit: integer().notNull(),
  toLimit: integer().notNull(),
  createdAt: text().notNull(),
});
