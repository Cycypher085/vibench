import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Store, hashSecret } from '../src/store.ts';
const dirs: string[] = [];
const stores: Store[] = [];
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'relay-store-')); dirs.push(dir);
  let now = Date.parse('2026-10-29T00:00:00Z');
  const store = Store.open(join(dir, 'relay.sqlite'), () => now); stores.push(store);
  return { store, dir, advance: (ms: number) => { now += ms; } };
}
afterEach(() => { for (const store of stores.splice(0)) store.close(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
describe('relay durable admission', () => {
  it('consumes an invite once and distinguishes invalid, expired, used and revoked', () => {
    const { store, advance } = setup();
    expect(() => store.redeem(`ri_${'x'.repeat(43)}`)).toThrow('invite_invalid');
    const used = store.createInvite('my mac'); const host = store.redeem(used.invite);
    expect(store.authenticate(host.hostId, host.credential).note).toBe('my mac');
    expect(() => store.redeem(used.invite)).toThrow('invite_used');
    expect(() => store.revokeInvite(used.id)).toThrow('invite_used_revoke_host');
    const revoked = store.createInvite('revoked'); store.revokeInvite(revoked.id);
    expect(() => store.redeem(revoked.invite)).toThrow('invite_revoked');
    const expired = store.createInvite('old'); advance(7 * 86400000);
    expect(() => store.redeem(expired.invite)).toThrow('invite_expired');
    expect(store.listInvites()).toEqual([]);
  });
  it('stores only domain-separated hashes and rejects hash-as-bearer; files are private', () => {
    const { store, dir } = setup(); const invite = store.createInvite('test'); const host = store.redeem(invite.invite);
    expect(hashSecret('invite', host.credential)).not.toBe(hashSecret('credential', host.credential));
    expect(() => store.authenticate(host.hostId, hashSecret('credential', host.credential))).toThrow('host_unauthorized');
    expect(JSON.stringify(store.listHosts())).not.toMatch(/Hash|credential/);
    expect(JSON.stringify(store.listHosts())).toContain(invite.id);
    for (const file of readdirSync(dir)) {
      expect(readFileSync(join(dir, file)).includes(Buffer.from(host.credential))).toBe(false);
      expect(readFileSync(join(dir, file)).includes(Buffer.from(invite.invite))).toBe(false);
      expect(statSync(join(dir, file)).mode & 0o777).toBe(0o600);
    }
  });
  it('revocation and counters survive reopen; wrong credential cannot discover revoked status', () => {
    const { store, dir } = setup(); const host = store.redeem(store.createInvite('persist').invite);
    store.record(host.hostId, 50, 70); store.revokeHost(host.hostId); store.close();
    const next = Store.open(join(dir, 'relay.sqlite')); stores.push(next);
    expect(() => next.authenticate(host.hostId, host.credential)).toThrow('host_revoked');
    expect(() => next.authenticate(host.hostId, 'wrong')).toThrow('host_unauthorized');
    expect(next.listHosts()[0]).toMatchObject({ bytesUp: 50, bytesDown: 70 });
  });
  it('owner lock excludes online/offline writers and is released on close', () => {
    const { store, dir } = setup();
    expect(() => Store.open(join(dir, 'relay.sqlite'))).toThrow();
    store.close(); const next = Store.open(join(dir, 'relay.sqlite')); stores.push(next);
    expect(next.listHosts()).toEqual([]);
  });
  it('failed host insertion rolls back invitation consumption', () => {
    const { store } = setup(); const invite = store.createInvite('rollback');
    store.sql.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON hosts BEGIN SELECT RAISE(ABORT, 'test'); END");
    expect(() => store.redeem(invite.invite)).toThrow();
    store.sql.exec('DROP TRIGGER fail_insert');
    expect(store.redeem(invite.invite).hostId).toMatch(/^rh_/);
  });
});

it('consistent SQLite snapshot restores used/revoked admission state and counters', () => {
  const { store, dir } = setup(); const used = store.createInvite('used'); const host = store.redeem(used.invite);
  store.revokeHost(host.hostId); store.record(host.hostId, 123, 456);
  const revoked = store.createInvite('revoked'); store.revokeInvite(revoked.id);
  const backup = join(dir, 'backup.sqlite'); store.sql.prepare('VACUUM INTO ?').run(backup);
  const restored = Store.open(backup); stores.push(restored);
  expect(() => restored.redeem(used.invite)).toThrow('invite_used');
  expect(() => restored.redeem(revoked.invite)).toThrow('invite_revoked');
  expect(() => restored.authenticate(host.hostId, host.credential)).toThrow('host_revoked');
  expect(restored.listHosts()[0]).toMatchObject({ bytesUp: 123, bytesDown: 456 });
});

const mac = 'a'.repeat(43);
const other = 'b'.repeat(43);
function issue(store: Store, member = true) {
  if (!member) return store.createInvite('manual').invite;
  const invite = 'vb_' + '0'.repeat(26);
  const expiresAt = new Date(store.now() + 86400000).toISOString();
  const result = store.register({ memberId: 'member', grantId: 'grant', leaseId: 'lease',
    expectedRevision: 0, tokenHash: hashSecret('invite', invite), expiresAt });
  expect(result.state).toBe('registered');
  return invite;
}

it.each([true, false])('rejoins after expiry once per concurrent attempt, preserving seats and member history (member=%s)', async member => {
  const { store, advance } = setup();
  store.seedLimit(1);
  const invite = issue(store, member);
  const first = store.redeem(invite, mac);
  const events = store.pendingEvents();
  const before = store.showMember('member');
  advance(8 * 86400000);
  // Both connections opened against the same roster, even though the SQLite writes run serially.
  const attempts = [store.joinSnapshot(), store.joinSnapshot()];
  const results = await Promise.allSettled(attempts.map(async snapshot => store.rejoin(invite, mac, snapshot)));
  expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected']);
  expect(results[1]).toMatchObject({ reason: new Error('invite_used') });
  const next = results[0]!;
  if (next.status !== 'fulfilled') throw next.reason;
  const { hostId, credential } = next.value.joined;
  expect(hostId).not.toBe(first.hostId);
  expect(credential).not.toBe(first.credential);
  expect(() => store.authenticate(first.hostId, first.credential)).toThrow('host_revoked');
  expect(store.authenticate(hostId, credential).id).toBe(hostId);
  expect(store.capacity()).toEqual({ limit: 1, used: 1 });
  expect(store.listHosts()).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: first.hostId, replacedBy: hostId, revokedAt: expect.any(String), inviteId: null }),
    expect.objectContaining({ id: hostId, replacedBy: null, machineBound: true, revokedAt: null, inviteId: expect.any(String) }),
  ]));
  expect(store.pendingEvents()).toEqual(events);
  if (member) expect(store.showMember('member')).toEqual({ ...before, hostId });
  expect(store.rejoin(invite, mac, store.joinSnapshot()).oldHostId).toBe(hostId);
});

it.each([[mac, other], [mac, undefined], [undefined, mac]])('rejects absent or mismatched bindings without disturbing the host (%s, %s)', (initial, presented) => {
  const { store } = setup();
  const invite = issue(store);
  const first = store.redeem(invite, initial);
  const before = store.listHosts();
  expect(() => store.rejoin(invite, presented, store.joinSnapshot())).toThrow('invite_used');
  expect(store.listHosts()).toEqual(before);
  expect(store.authenticate(first.hostId, first.credential).id).toBe(first.hostId);
});

it.each(['revoke', 'suspend', 'replace', 'inactive', 'stale'] as const)('cannot restore a withdrawn grant (%s)', action => {
  const { store } = setup();
  const invite = issue(store);
  const first = store.redeem(invite, mac);
  if (action === 'revoke') store.revokeHost(first.hostId);
  else if (action === 'inactive') store.sql.exec("UPDATE members SET status='suspended'");
  else if (action === 'stale') store.sql.exec('UPDATE members SET currentGrantId=NULL');
  else store.changeMember('member', action, 2);
  const before = store.listHosts();
  expect(() => store.rejoin(invite, mac, store.joinSnapshot())).toThrow('invite_used');
  expect(store.listHosts()).toEqual(before);
});

it('rolls back replacement on a failed machine write and keeps a restorable, hashed binding', () => {
  const { store, dir } = setup();
  const invite = issue(store, false);
  const first = store.redeem(invite, mac);
  const hash = hashSecret('machine', mac);
  expect(store.sql.prepare('SELECT machineHash FROM host_machines').get()).toEqual({ machineHash: hash });
  expect(JSON.stringify(store.listHosts())).not.toContain(hash);
  expect(JSON.stringify(store.listHosts())).not.toContain(mac);
  store.sql.exec("CREATE TRIGGER fail BEFORE INSERT ON host_machines BEGIN SELECT RAISE(ABORT, 'write_failed'); END");
  expect(() => store.rejoin(invite, mac, store.joinSnapshot())).toThrow();
  store.sql.exec('DROP TRIGGER fail');
  const backup = join(dir, 'snapshot.sqlite');
  store.sql.prepare('VACUUM INTO ?').run(backup);
  expect(readFileSync(backup).includes(Buffer.from(mac))).toBe(false);
  const restored = Store.open(backup); stores.push(restored);
  expect(restored.listHosts()).toMatchObject([{ id: first.hostId, revokedAt: null, replacedBy: null, note: 'manual' }]);
  expect(restored.rejoin(invite, mac, restored.joinSnapshot()).oldHostId).toBe(first.hostId);
});

it('adds only host_machines to v2 and rolls back the entire startup transaction on collision', () => {
  const { store, dir } = setup();
  const schema = (db: DatabaseSync) => db.prepare("SELECT name, sql FROM sqlite_master WHERE name <> 'host_machines' ORDER BY name").all();
  const path = join(dir, 'relay.sqlite');
  expect(store.sql.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 2 });
  const before = schema(store.sql);
  store.sql.exec('DROP TABLE host_machines');
  store.close();
  const upgraded = Store.open(path); stores.push(upgraded);
  expect(schema(upgraded.sql)).toEqual(before);
  expect(upgraded.sql.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 2 });
  upgraded.sql.exec('DROP TABLE host_machines; DROP TABLE capacity_changes; CREATE TABLE host_machines (x)');
  upgraded.close();
  expect(() => Store.open(path)).toThrow();
  const db = new DatabaseSync(path);
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'capacity_changes'").get()).toBeUndefined();
  db.close();
});

it('seeded admission model keeps one live host per code and never restores withdrawn codes', () => {
  const { store } = setup();
  let seed = 20261221;
  const draw = (size: number) => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * size);
  };
  // Each history follows one member and all of their withdrawn grants.
  for (let n = 0; n < 12; n++) {
    const memberId = 'member-' + n;
    let revision = 0;
    let suspended = false;
    let invite: string | undefined;
    let host: ReturnType<Store['redeem']> | undefined;
    let machine: string | undefined;
    const history = new Map<string, string[]>();
    const withdrawn: string[] = [];
    for (let step = 0; step < 32; step++) {
      const op = draw(8);
      const presented = [mac, other, undefined][draw(3)];
      if (!invite) {
        if (suspended) {
          store.changeMember(memberId, 'resume', revision++);
          suspended = false;
        }
        invite = memberId + '-' + step;
        expect(store.register({ memberId, grantId: invite, leaseId: invite, expectedRevision: revision++,
          expiresAt: new Date(store.now() + 86400000).toISOString(), tokenHash: hashSecret('invite', invite) }).state).toBe('registered');
        history.set(invite, []);
      } else if (!host) {
        machine = presented;
        host = store.redeem(invite, machine);
        history.get(invite)!.push(host.hostId);
        revision++;
      } else if (op < 3) {
        if (op === 0) store.revokeHost(host.hostId);
        else store.changeMember(memberId, op === 1 ? 'suspend' : 'replace', revision);
        suspended = op === 1;
        revision++;
        withdrawn.push(invite);
        invite = host = undefined;
      } else if (op < 5) {
        store.authenticate(host.hostId, host.credential, presented);
        machine = presented ?? machine;
      } else {
        const candidate = op === 5 ? presented : machine;
        const code = invite;
        const attempt = () => store.rejoin(code, candidate, store.joinSnapshot());
        const used = () => store.listHosts().filter(h => !h.revokedAt).length;
        const count = used();
        if (candidate && candidate === machine) {
          host = attempt().joined;
          history.get(invite)!.push(host.hostId);
        } else expect(attempt).toThrow('invite_used');
        expect(used()).toBe(count);
      }
      if (withdrawn.length) {
        const old = withdrawn[draw(withdrawn.length)]!;
        for (const value of [mac, other]) expect(() => store.rejoin(old, value, store.joinSnapshot())).toThrow('invite_used');
      }
      const live = new Set(store.listHosts().filter(h => !h.revokedAt).map(h => h.id));
      for (const [code, ids] of history)
        expect(ids.filter(id => live.has(id))).toEqual(code === invite && host ? [host.hostId] : []);
    }
  }
});
