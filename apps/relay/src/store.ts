import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { hostMachines, hosts, invites, memberEvents } from './schema.ts';
import * as membership from './members.ts';
import * as limit from './capacity.ts';

export const randomToken = (prefix = '', bytes = 32) => prefix + randomBytes(bytes).toString('base64url');
export const hashSecret = (kind: 'invite' | 'credential' | 'machine', value: string) => createHash('sha256').update(`vibench-relay:${kind}:v1\0`).update(value).digest('hex');

function migrateMachines(database: DatabaseSync) {
  database.exec(`CREATE TABLE IF NOT EXISTS host_machines (
    hostId TEXT PRIMARY KEY NOT NULL REFERENCES hosts(id),
    machineHash TEXT,
    replacedBy TEXT REFERENCES hosts(id),
    updatedAt TEXT NOT NULL
  )`);
  database.prepare('SELECT hostId, machineHash, replacedBy, updatedAt FROM host_machines LIMIT 1').all();
}

function sameHash(expected: string | null | undefined, actual: string) {
  return !!expected && Buffer.byteLength(expected) === actual.length && timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

function createHost(tx: membership.Tx, note: string, joinedAt: string, machineHash?: string) {
  const hostId = randomToken('rh_');
  const credential = randomToken('rc_');
  const inserted = tx.insert(hosts)
    .values({ id: hostId, credentialHash: hashSecret('credential', credential), note, joinedAt })
    .run();
  if (machineHash) tx.insert(hostMachines).values({ hostId, machineHash, updatedAt: joinedAt }).run();
  return { joined: { hostId, credential, joinedAt }, rowId: Number(inserted.lastInsertRowid) };
}

/** One process owns a database. SQLite's OS lock is automatically released even after SIGKILL. */
export class Store {
  readonly sql: DatabaseSync;
  private readonly owner: DatabaseSync;
  private readonly db: ReturnType<typeof drizzle>;
  private closed = false;
  private lastHostRow: number;
  readonly now: () => number;
  private constructor(database: DatabaseSync, owner: DatabaseSync, now: () => number) {
    this.now = now; this.sql = database; this.owner = owner; this.db = drizzle({ client: database });
    this.lastHostRow = Number(database.prepare('SELECT max(rowid) AS n FROM hosts').get()!.n);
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
      const version = Number(database.prepare('PRAGMA user_version').get()!['user_version']);
      if (version > 2) throw new Error('unsupported_database_version');
      // Keep schema 2 compatible with existing snapshot readers and the previous relay.
      database.exec('BEGIN IMMEDIATE');
      if (version === 0) database.exec(readFileSync(new URL('../drizzle/0001-initial.sql', import.meta.url), 'utf8'));
      if (version < 2) database.exec(readFileSync(new URL('../drizzle/0002-members.sql', import.meta.url), 'utf8'));
      limit.migrate(database);
      migrateMachines(database);
      database.exec('COMMIT');
      for (const suffix of ['-wal', '-shm']) chmodSync(path + suffix, 0o600);
      return new Store(database, owner, now);
    } catch (error) { database?.close(); owner?.close(); throw error; }
  }
  register(grant: membership.Grant) {
    return this.db.transaction(
      (tx) => membership.register(tx, grant, new Date(this.now()).toISOString(), randomToken('inv_', 16)),
      { behavior: 'immediate' },
    );
  }
  showMember(id: string) {
    return membership.show(this.db, id, new Date(this.now()).toISOString());
  }
  changeMember(id: string, action: membership.Action, revision: number) {
    return this.db.transaction(
      (tx) => membership.change(tx, id, action, revision, new Date(this.now()).toISOString()),
      { behavior: 'immediate' },
    );
  }
  pendingEvents() {
    return this.db
      .select({ memberId: memberEvents.memberId, revision: memberEvents.revision, state: memberEvents.state })
      .from(memberEvents)
      .where(isNull(memberEvents.syncedAt))
      .orderBy(memberEvents.id)
      .limit(20)
      .all()
      .map((event) => ({ version: 1, ...event }));
  }
  acknowledge(memberId: string, revision: number) {
    this.db
      .update(memberEvents)
      .set({ syncedAt: new Date(this.now()).toISOString() })
      .where(and(eq(memberEvents.memberId, memberId), eq(memberEvents.revision, revision)))
      .run();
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
    this.db.transaction(
      (tx) => {
        const invite = tx.select().from(invites).where(eq(invites.id, id)).get();
        if (invite?.usedAt) throw new Error('invite_used_revoke_host');
        if (!invite || invite.revokedAt) return;
        const revokedAt = new Date(this.now()).toISOString();
        tx.update(invites).set({ revokedAt }).where(eq(invites.id, id)).run();
        membership.revoked(tx, id, revokedAt);
      },
      { behavior: 'immediate' },
    );
    return { ok: true };
  }
  /** The hard limit and the unrevoked hosts counted against it; undefined on a relay without one. Throws when unreadable. */
  capacity() { return limit.read(this.db); }
  seedLimit(value: number) { limit.seed(this.db, value, new Date(this.now()).toISOString()); }
  raiseLimit(from: number, to: number) {
    return this.db.transaction((tx) => limit.raise(tx, from, to, new Date(this.now()).toISOString()), { behavior: 'immediate' });
  }
  /** Same checks as redeem, without writing: whether this code could be used now. Returns its member link, if it has one. */
  screen(invite: string) { return this.inspect(this.db, invite).link; }
  private inspect(db: membership.DB | membership.Tx, invite: string) {
    const item = db.select().from(invites).where(eq(invites.tokenHash, hashSecret('invite', invite))).get();
    if (!item) throw new Error('invite_invalid');
    if (item.usedAt) throw new Error('invite_used');
    if (item.revokedAt) throw new Error('invite_revoked');
    const link = membership.link(db, item.id);
    if (Date.parse(item.expiresAt) <= this.now()) throw new Error(link ? 'invite_expired_linked' : 'invite_expired');
    if (link) membership.eligible(db, link);
    return { item, link };
  }
  // Hosts are only appended or revoked. Snapshot the last committed row at WS upgrade, before the first frame:
  // two concurrent requests cannot replace each other's new host, even in the same millisecond.
  joinSnapshot() { return this.lastHostRow; }
  redeem(invite: string, machine?: string) {
    const result = this.db.transaction(
      (tx) => {
        const { item, link } = this.inspect(tx, invite);
        // The limit is read in the same immediate transaction that writes the host: no entry point can pass a stale count.
        const cap = limit.read(tx);
        if (cap && cap.used >= cap.limit) throw new Error(link ? 'relay_full' : 'relay_full_manual');
        const joinedAt = new Date(this.now()).toISOString();
        membership.consume(tx, item.id, joinedAt);
        const created = createHost(tx, item.note, joinedAt, machine && hashSecret('machine', machine));
        const changed = tx
          .update(invites)
          .set({ hostId: created.joined.hostId, usedAt: joinedAt })
          .where(and(eq(invites.id, item.id), isNull(invites.usedAt)))
          .run();
        if (Number(changed.changes) !== 1) throw new Error('invite_used');
        return created;
      },
      { behavior: 'immediate' },
    );
    this.lastHostRow = result.rowId;
    return result.joined;
  }
  rejoin(invite: string, machine: string | undefined, snapshot: number) {
    if (!machine) throw new Error('invite_used');
    const machineHash = hashSecret('machine', machine);
    const result = this.db.transaction((tx) => {
      const row = tx.select({ invite: invites, machineHash: hostMachines.machineHash })
        .from(invites)
        .innerJoin(hosts, eq(hosts.id, invites.hostId))
        .innerJoin(hostMachines, eq(hostMachines.hostId, hosts.id))
        .where(and(eq(invites.tokenHash, hashSecret('invite', invite)), isNull(invites.revokedAt),
          isNull(hosts.revokedAt), sql`${hosts}.rowid <= ${snapshot}`)).get();
      if (!row?.invite.usedAt || !row.invite.hostId || !sameHash(row.machineHash, machineHash) ||
          !membership.canRejoin(tx, row.invite.id)) throw new Error('invite_used');

      const oldHostId = row.invite.hostId;
      const now = new Date(this.now()).toISOString();
      tx.update(hosts).set({ revokedAt: now }).where(eq(hosts.id, oldHostId)).run();
      const created = createHost(tx, row.invite.note, now, machineHash);
      const hostId = created.joined.hostId;
      tx.update(invites).set({ hostId }).where(eq(invites.id, row.invite.id)).run();
      tx.update(hostMachines).set({ machineHash: null, replacedBy: hostId, updatedAt: now })
        .where(eq(hostMachines.hostId, oldHostId)).run();
      return { ...created, oldHostId };
    }, { behavior: 'immediate' });
    this.lastHostRow = result.rowId;
    return { joined: result.joined, oldHostId: result.oldHostId };
  }
  authenticate(id: string, credential: string, machine?: string) {
    const host = this.db.select().from(hosts).where(eq(hosts.id, id)).get();
    const actual = Buffer.from(hashSecret('credential', credential), 'hex');
    const expected = Buffer.from(host?.credentialHash ?? '0'.repeat(64), 'hex');
    if (!timingSafeEqual(actual, expected) || !host) throw new Error('host_unauthorized');
    if (host.revokedAt) throw new Error('host_revoked');
    if (machine) {
      const machineHash = hashSecret('machine', machine);
      const binding = this.db.select().from(hostMachines).where(eq(hostMachines.hostId, id)).get();
      if (!sameHash(binding?.machineHash, machineHash)) {
        const values = { machineHash, updatedAt: new Date(this.now()).toISOString() };
        this.db.insert(hostMachines).values({ hostId: id, ...values })
          .onConflictDoUpdate({ target: hostMachines.hostId, set: values }).run();
      }
    }
    return host;
  }
  revokeHost(id: string) {
    this.db.transaction(
      (tx) => {
        const revokedAt = new Date(this.now()).toISOString();
        const changed = tx
          .update(hosts)
          .set({ revokedAt })
          .where(and(eq(hosts.id, id), isNull(hosts.revokedAt)))
          .run();
        if (!changed.changes) return;
        const invite = tx.select({ id: invites.id }).from(invites).where(eq(invites.hostId, id)).get();
        if (invite) membership.revoked(tx, invite.id, revokedAt);
      },
      { behavior: 'immediate' },
    );
    return { ok: true };
  }
  listHosts() {
    return this.db.select({ id: hosts.id, note: hosts.note, joinedAt: hosts.joinedAt, revokedAt: hosts.revokedAt,
      lastSeenAt: hosts.lastSeenAt, bytesUp: hosts.bytesUp, bytesDown: hosts.bytesDown, inviteId: invites.id,
      machineBound: sql`${hostMachines.machineHash} IS NOT NULL`.mapWith(Boolean), replacedBy: hostMachines.replacedBy })
      .from(hosts).leftJoin(invites, eq(invites.hostId, hosts.id))
      .leftJoin(hostMachines, eq(hostMachines.hostId, hosts.id)).all();
  }
  record(id: string, up: number, down: number) {
    this.db.update(hosts).set({ bytesUp: sql`${hosts.bytesUp} + ${up}`, bytesDown: sql`${hosts.bytesDown} + ${down}`,
      lastSeenAt: new Date(this.now()).toISOString() }).where(eq(hosts.id, id)).run();
  }
  close() { if (this.closed) return; this.closed = true; this.sql.close(); this.owner.close(); }
}
