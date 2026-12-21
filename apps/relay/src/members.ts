import { and, eq, isNull } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/node-sqlite';
import { z } from 'zod';
import { hosts, invites, memberEvents, memberInvites, members } from './schema.ts';

export const memberId = z.uuidv4().lowercase();
export const grantSchema = z.strictObject({
  memberId,
  grantId: memberId,
  leaseId: memberId,
  expectedRevision: z.int().nonnegative(),
  tokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  expiresAt: z.iso.datetime({ precision: 3 }),
});
export type Grant = z.infer<typeof grantSchema>;
export type Action = 'replace' | 'suspend' | 'resume';
export type DB = ReturnType<typeof drizzle>;
export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
type Member = typeof members.$inferSelect;

function current(db: DB | Tx, member: Member) {
  if (!member.currentGrantId) return;
  const row = db
    .select({ invite: invites, revision: memberInvites.revision })
    .from(memberInvites)
    .innerJoin(invites, eq(invites.id, memberInvites.inviteId))
    .where(and(eq(memberInvites.grantId, member.currentGrantId), eq(memberInvites.memberId, member.id)))
    .get();
  if (!row || row.revision + (row.invite.usedAt ? 1 : 0) !== member.revision)
    throw new Error('member_revision_conflict');
  return row.invite;
}

export function show(db: DB, id: string, now: string) {
  const member = db.select().from(members).where(eq(members.id, id)).get();
  const invite = member && current(db, member);
  const state = !member
    ? 'unknown'
    : member.status === 'suspended'
      ? 'suspended'
      : !invite
        ? 'open'
        : invite.usedAt
          ? 'redeemed'
          : invite.expiresAt <= now
            ? 'expired'
            : 'registered';
  return {
    id,
    revision: member?.revision ?? 0,
    state,
    grantId: member?.currentGrantId ?? null,
    inviteId: invite?.id ?? null,
    hostId: invite?.hostId ?? null,
    expiresAt: invite?.expiresAt ?? null,
  };
}

function activeHost(tx: DB | Tx, id: string) {
  return tx
    .select({ id: hosts.id })
    .from(memberInvites)
    .innerJoin(invites, eq(invites.id, memberInvites.inviteId))
    .innerJoin(hosts, eq(hosts.id, invites.hostId))
    .where(and(eq(memberInvites.memberId, id), isNull(hosts.revokedAt)))
    .get();
}

export function register(tx: Tx, grant: Grant, now: string, inviteId: string) {
  const { memberId, grantId, leaseId, expectedRevision, tokenHash, expiresAt } = grant;
  const member = tx.select().from(members).where(eq(members.id, memberId)).get();
  const revision = member?.revision ?? 0;
  const base = { version: 1, memberId, grantId, leaseId, revision };
  const rejected = { ...base, state: 'rejected' };
  if (
    member?.status === 'suspended' ||
    expiresAt <= now ||
    Date.parse(expiresAt) > Date.parse(now) + 7 * 86400000 + 60000
  )
    return rejected;
  const invite = member && current(tx, member);
  if (invite?.usedAt || activeHost(tx, memberId)) return rejected;
  // A new lease may repeat the exact same grant after a lost response or an explicit resend.
  if (
    member?.currentGrantId === grantId &&
    invite &&
    !invite.revokedAt &&
    invite.tokenHash === tokenHash &&
    invite.expiresAt === expiresAt &&
    expectedRevision + 1 === revision
  ) {
    return { ...base, state: 'registered' };
  }
  if (
    revision !== expectedRevision ||
    (invite && invite.expiresAt > now) ||
    tx.select().from(memberInvites).where(eq(memberInvites.grantId, grantId)).get() ||
    tx.select().from(invites).where(eq(invites.tokenHash, tokenHash)).get()
  )
    return rejected;
  if (!member) tx.insert(members).values({ id: memberId, status: 'active', revision }).run();
  tx.insert(invites).values({ id: inviteId, tokenHash, createdAt: now, expiresAt, note: '' }).run();
  tx.insert(memberInvites)
    .values({ memberId, grantId, inviteId, revision: revision + 1 })
    .run();
  tx.update(members)
    .set({ currentGrantId: grantId, revision: revision + 1 })
    .where(eq(members.id, memberId))
    .run();
  return { ...base, revision: revision + 1, state: 'registered' };
}

// Every transition except registration leaves a durable, ordered status receipt and an audit record.
function advance(tx: Tx, member: Member, action: Action | 'redeem' | 'revoke', now: string) {
  const state = action === 'suspend' ? 'suspended' : action === 'redeem' ? 'redeemed' : 'open';
  const revision = member.revision + 1;
  tx.update(members)
    .set({
      revision,
      status: state === 'suspended' ? 'suspended' : 'active',
      currentGrantId: state === 'redeemed' ? member.currentGrantId : null,
    })
    .where(eq(members.id, member.id))
    .run();
  tx.insert(memberEvents).values({ memberId: member.id, revision, action, state, createdAt: now }).run();
}

/** The member and grant an invite was registered for. Manual and pre-migration invitations have none. */
export function link(db: DB | Tx, inviteId: string) {
  return db.select().from(memberInvites).where(eq(memberInvites.inviteId, inviteId)).get();
}

/** Throws invite_revoked unless the invite is still the member's current grant on an active, host-less member. */
export function eligible(db: DB | Tx, link: typeof memberInvites.$inferSelect) {
  const member = db.select().from(members).where(eq(members.id, link.memberId)).get();
  if (
    member?.status !== 'active' ||
    member.currentGrantId !== link.grantId ||
    member.revision !== link.revision ||
    activeHost(db, link.memberId)
  )
    throw new Error('invite_revoked');
  return member;
}

/** A used member code stays on the same grant, one revision past registration. */
export function canRejoin(tx: Tx, inviteId: string) {
  const found = link(tx, inviteId);
  if (!found) return true;
  const member = tx.select().from(members).where(eq(members.id, found.memberId)).get();
  return member?.status === 'active' && member.currentGrantId === found.grantId && member.revision === found.revision + 1;
}

export function consume(tx: Tx, inviteId: string, now: string) {
  const found = link(tx, inviteId);
  if (found) advance(tx, eligible(tx, found), 'redeem', now);
}

export function change(tx: Tx, id: string, action: Action, revision: number, now: string) {
  // Fence even a first request still queued on the survey side.
  if (revision === 0 && action !== 'resume')
    tx.insert(members).values({ id, status: 'active', revision }).onConflictDoNothing().run();
  const member = tx.select().from(members).where(eq(members.id, id)).get();
  if (!member || member.revision !== revision) throw new Error('member_revision_conflict');
  if (action === 'resume' && member.status !== 'suspended') throw new Error('member_not_suspended');
  if (action !== 'resume' && member.status === 'suspended') throw new Error('member_suspended');
  const invite = current(tx, member);
  if (invite) {
    tx.update(invites).set({ revokedAt: now }).where(eq(invites.id, invite.id)).run();
    if (invite.hostId) tx.update(hosts).set({ revokedAt: now }).where(eq(hosts.id, invite.hostId)).run();
  }
  advance(tx, member, action, now);
  return invite?.hostId;
}

export function revoked(tx: Tx, inviteId: string, now: string) {
  const row = tx
    .select({ member: members })
    .from(memberInvites)
    .innerJoin(members, eq(members.currentGrantId, memberInvites.grantId))
    .where(eq(memberInvites.inviteId, inviteId))
    .get();
  if (row) advance(tx, row.member, 'revoke', now);
}
