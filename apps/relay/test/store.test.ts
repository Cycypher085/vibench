import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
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
