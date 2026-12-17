import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { hosts, invites } from './schema.ts';

export const randomToken = (prefix = '', bytes = 32) => prefix + randomBytes(bytes).toString('base64url');
export const hashSecret = (kind: 'invite' | 'credential', value: string) => createHash('sha256').update(`vibench-relay:${kind}:v1\0`).update(value).digest('hex');

/** One process owns a database. SQLite's OS lock is automatically released even after SIGKILL. */
export class Store {
  readonly sql: DatabaseSync;
  private readonly owner: DatabaseSync;
  private readonly db: ReturnType<typeof drizzle>;
  private closed = false;
  readonly now: () => number;
  private constructor(database: DatabaseSync, owner: DatabaseSync, now: () => number) {
    this.now = now; this.sql = database; this.owner = owner; this.db = drizzle({ client: database });
  }
  // Startup boundary: unwind both file handles if lock acquisition/migration fails.
  static open(path: string, now: () => number = Date.now): Store {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); chmodSync(dirname(path), 0o700);
    let owner: DatabaseSync | undefined; let database: DatabaseSync | undefined;
    try {
      owner = new DatabaseSync(`${path}.owner`); chmodSync(`${path}.owner`, 0o600);
      owner.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
      database = new DatabaseSync(path); chmodSync(path, 0o600);
      database.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
      const version = database.prepare('PRAGMA user_version').get()!['user_version'];
      if (version === 0) {
        database.exec('BEGIN IMMEDIATE');
        database.exec(readFileSync(new URL('../drizzle/0001-initial.sql', import.meta.url), 'utf8'));
        database.exec('COMMIT');
      } else if (version !== 1) throw new Error('unsupported_database_version');
      for (const suffix of ['-wal', '-shm']) chmodSync(path + suffix, 0o600);
      return new Store(database, owner, now);
    } catch (error) { database?.close(); owner?.close(); throw error; }
  }
  createInvite(note: string) {
    if (note.length > 200) throw new Error('invalid_note');
    const invite = randomToken('ri_'); const id = randomToken('inv_', 16);
    const createdAt = new Date(this.now()).toISOString(); const expiresAt = new Date(this.now() + 7 * 86400000).toISOString();
    this.db.insert(invites).values({ id, tokenHash: hashSecret('invite', invite), note, createdAt, expiresAt }).run();
    return { id, invite, expiresAt };
  }
  listInvites() {
    return this.db.select({ id: invites.id, note: invites.note, createdAt: invites.createdAt, expiresAt: invites.expiresAt })
      .from(invites).where(and(isNull(invites.usedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date(this.now()).toISOString()))).all();
  }
  revokeInvite(id: string) {
    const invite = this.db.select().from(invites).where(eq(invites.id, id)).get();
    if (invite?.usedAt) throw new Error('invite_used_revoke_host');
    this.db.update(invites).set({ revokedAt: new Date(this.now()).toISOString() }).where(and(eq(invites.id, id), isNull(invites.revokedAt))).run();
    return { ok: true };
  }
  redeem(invite: string) {
    return this.db.transaction(tx => {
      const item = tx.select().from(invites).where(eq(invites.tokenHash, hashSecret('invite', invite))).get();
      if (!item) throw new Error('invite_invalid');
      if (item.usedAt) throw new Error('invite_used');
      if (item.revokedAt) throw new Error('invite_revoked');
      if (Date.parse(item.expiresAt) <= this.now()) throw new Error('invite_expired');
      const hostId = randomToken('rh_'); const credential = randomToken('rc_'); const joinedAt = new Date(this.now()).toISOString();
      tx.insert(hosts).values({ id: hostId, credentialHash: hashSecret('credential', credential), note: item.note, joinedAt }).run();
      const changed = tx.update(invites).set({ hostId, usedAt: joinedAt }).where(and(eq(invites.id, item.id), isNull(invites.usedAt))).run();
      if (Number(changed.changes) !== 1) throw new Error('invite_used');
      return { hostId, credential, joinedAt };
    }, { behavior: 'immediate' });
  }
  authenticate(id: string, credential: string) {
    const host = this.db.select().from(hosts).where(eq(hosts.id, id)).get();
    const actual = Buffer.from(hashSecret('credential', credential), 'hex');
    const expected = Buffer.from(host?.credentialHash ?? '0'.repeat(64), 'hex');
    if (!timingSafeEqual(actual, expected) || !host) throw new Error('host_unauthorized');
    if (host.revokedAt) throw new Error('host_revoked');
    return host;
  }
  revokeHost(id: string) {
    this.db.update(hosts).set({ revokedAt: new Date(this.now()).toISOString() }).where(and(eq(hosts.id, id), isNull(hosts.revokedAt))).run();
    return { ok: true };
  }
  listHosts() {
    return this.db.select({ id: hosts.id, note: hosts.note, joinedAt: hosts.joinedAt, revokedAt: hosts.revokedAt,
      lastSeenAt: hosts.lastSeenAt, bytesUp: hosts.bytesUp, bytesDown: hosts.bytesDown, inviteId: invites.id })
      .from(hosts).leftJoin(invites, eq(invites.hostId, hosts.id)).all();
  }
  record(id: string, up: number, down: number) {
    this.db.update(hosts).set({ bytesUp: sql`${hosts.bytesUp} + ${up}`, bytesDown: sql`${hosts.bytesDown} + ${down}`,
      lastSeenAt: new Date(this.now()).toISOString() }).where(eq(hosts.id, id)).run();
  }
  close() { if (this.closed) return; this.closed = true; this.sql.close(); this.owner.close(); }
}
