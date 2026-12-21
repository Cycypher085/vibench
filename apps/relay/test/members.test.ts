import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it } from 'vitest';
import { Store, hashSecret } from '../src/store.ts';
import { vbJoin } from '../../../packages/connection/fixtures/relay.ts';
import { relayFirstSchema } from '@vibench/connection/relay';
import fixture from '../../../landing-design/publish/test/access-sync.json' with { type: 'json' };

const grant = fixture.claim.response.grants[0]!;
const id = grant.memberId;
const other = { ...grant, grantId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', tokenHash: hashSecret('invite', 'other') };
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'relay-member-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'relay.sqlite');
  let now = fixture.timestamp;
  function open(file = path) {
    const store = Store.open(file, () => now);
    cleanups.push(() => store.close());
    return store;
  }
  return {
    path,
    open,
    expire: () => {
      now = Date.parse(grant.expiresAt);
    },
  };
}

it('migrates v1 atomically, releases ownership after failure and preserves legacy admission', () => {
  const { path, open } = setup();
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('../drizzle/0001-initial.sql', import.meta.url), 'utf8'));
  db.prepare("INSERT INTO hosts VALUES ('old',?,'manual','then',NULL,NULL,12,34)").run(
    hashSecret('credential', 'credential'),
  );
  db.prepare("INSERT INTO invites VALUES ('legacy',?,'manual','then',?,NULL,NULL,NULL)").run(
    hashSecret('invite', 'code'),
    grant.expiresAt,
  );
  db.exec('CREATE TABLE member_invites (x)');
  db.close();
  expect(() => open()).toThrow();
  const failed = new DatabaseSync(path);
  expect(failed.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 1 });
  expect(failed.prepare("SELECT name FROM sqlite_master WHERE name='members'").get()).toBeUndefined();
  failed.exec('DROP TABLE member_invites');
  failed.close();
  const store = open();
  expect(store.sql.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 2 });
  expect(store.authenticate('old', 'credential')).toMatchObject({ bytesUp: 12, bytesDown: 34 });
  expect(store.redeem('code').hostId).toMatch(/^rh_/);
});

it('matches the survey hash, rejects changed grants and fences replay and replacement by revision', () => {
  const store = setup().open();
  expect(hashSecret('invite', fixture.code)).toBe(grant.tokenHash);
  expect(store.register(grant)).toEqual(fixture.ack.body);
  expect(store.register({ ...grant, leaseId: id })).toEqual({ ...fixture.ack.body, leaseId: id });
  for (const change of [
    { tokenHash: other.tokenHash },
    { memberId: other.grantId },
    { expectedRevision: 1 },
    { expiresAt: new Date(Date.parse(grant.expiresAt) - 1).toISOString() },
    { ...other, expectedRevision: 1 },
  ]) {
    expect(store.register({ ...grant, ...change }).state).toBe('rejected');
  }
  store.sql.exec("CREATE TRIGGER fail_event BEFORE INSERT ON member_events BEGIN SELECT RAISE(ABORT, 'event'); END");
  expect(() => store.redeem(fixture.code)).toThrow();
  expect(store.listHosts()).toHaveLength(0);
  store.sql.exec('DROP TRIGGER fail_event');
  const host = store.redeem(fixture.code);
  expect(store.register({ ...other, expectedRevision: 2 }).state).toBe('rejected');
  store.changeMember(id, 'suspend', 2);
  expect(store.register(grant)).toEqual(fixture.rejected);
  expect(store.register({ ...other, expectedRevision: 3 }).state).toBe('rejected');
  expect(() => store.changeMember(id, 'replace', 3)).toThrow('member_suspended');
  store.changeMember(id, 'resume', 3);
  expect(store.pendingEvents()).toEqual(fixture.events);
  expect(() => store.authenticate(host.hostId, host.credential)).toThrow('host_revoked');
  expect(() => store.redeem(fixture.code)).toThrow('invite_used');
  expect(store.register({ ...other, expectedRevision: 4 }).revision).toBe(5);
  const replacement = store.redeem('other');
  expect(() => store.changeMember(id, 'suspend', 2)).toThrow('member_revision_conflict');
  expect(store.authenticate(replacement.hostId, replacement.credential).id).toBe(replacement.hostId);
});

it.each(['expired', 'revoked', 'suspended'])('rejects a vb_ grant before first redemption when %s', (reason) => {
  const { open, expire } = setup();
  const store = open();
  expect(relayFirstSchema.parse(vbJoin)).toEqual(vbJoin);
  const { invite } = vbJoin;
  expect(() => store.redeem(invite)).toThrow('invite_invalid');
  expect(store.register({ ...grant, tokenHash: hashSecret('invite', invite) }).state).toBe('registered');
  if (reason === 'expired') expire();
  if (reason === 'revoked') store.revokeInvite(store.listInvites()[0]!.id);
  if (reason === 'suspended') store.changeMember(id, 'suspend', 1);
  expect(() => store.redeem(invite)).toThrow(reason === 'expired' ? 'invite_expired' : 'invite_revoked');
  expect(store.listHosts()).toHaveLength(0);
});

it('rejects stale first claims, blocks unused codes permanently and keeps legacy revoke paths in sync', () => {
  const store = setup().open();
  store.changeMember(id, 'suspend', 0);
  store.changeMember(id, 'resume', 1);
  expect(store.register(grant).state).toBe('rejected');
  store.register({ ...grant, expectedRevision: 2 });
  store.revokeInvite(store.listInvites()[0]!.id);
  expect(() => store.redeem(fixture.code)).toThrow('invite_revoked');
  store.register({ ...other, expectedRevision: 4 });
  const host = store.redeem('other');
  store.revokeHost(host.hostId);
  store.revokeHost(host.hostId);
  expect(store.showMember(id)).toMatchObject({ revision: 7, state: 'open', hostId: null });
  expect(store.pendingEvents().at(-1)).toMatchObject({ revision: 7, state: 'open' });
});

it('applies expiry at the exact deadline and preserves v2 grants and events on snapshot restore without sync', () => {
  const { open, expire, path } = setup();
  const store = open();
  store.register(grant);
  expire();
  expect(store.register(grant).state).toBe('rejected');
  expect(() => store.redeem(fixture.code)).toThrow('invite_expired');
  const next = { ...other, expectedRevision: 1, expiresAt: new Date(Date.parse(grant.expiresAt) + 1000).toISOString() };
  expect(store.register(next).state).toBe('registered');
  const host = store.redeem('other');
  store.sql.prepare('VACUUM INTO ?').run(path + '.copy');
  const restored = open(path + '.copy');
  expect(restored.authenticate(host.hostId, host.credential).id).toBe(host.hostId);
  expect(restored.pendingEvents()).toEqual(store.pendingEvents());
  expect(restored.register(next).state).toBe('rejected');
});
