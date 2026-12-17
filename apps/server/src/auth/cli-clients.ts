import { randomBytes, randomInt } from 'node:crypto';
import { and, count, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import type { CliAuthorization, CliClient, CliClientUpdate, CliPermission, CliPollResponse, User } from '@vibench/http';
import type { Db, Tx } from '../db/client.ts';
import { cliClients, users } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { newId } from '../ids.ts';
import { hashToken } from './service.ts';

const WINDOW_MS = 20 * 60_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
type Row = typeof cliClients.$inferSelect;

function userCode(): string {
  const chars = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return chars.slice(0, 4).join('') + '-' + chars.slice(4).join('');
}

function clientView(row: Row): CliClient {
  if (!row.permission || !row.approvedAt) throw new Error('client missing approval');
  return { id: row.id, name: row.name, permission: row.permission, approvedAt: row.approvedAt, lastUsedAt: row.lastUsedAt };
}

function authorization(row: Row, code: string): CliAuthorization {
  return { name: row.name, userCode: code, requestedAt: row.requestedAt,
    status: row.approvedAt ? 'approved' : row.deniedAt ? 'denied' : 'pending' };
}

function lookup(tx: Tx, code: string, now: string): Row {
  const row = tx.select().from(cliClients).where(eq(cliClients.userCodeHash, hashToken(code))).get();
  if (!row || row.expiresAt <= now) throw new AppError(410, 'authorization_expired', '验证码已失效，请重新申请');
  return row;
}

function cleanup(tx: Tx, now: string): void {
  const expired = lte(cliClients.expiresAt, now);
  tx.delete(cliClients).where(and(isNull(cliClients.tokenHash), expired)).run();
  tx.update(cliClients).set({ userCodeHash: null }).where(and(isNotNull(cliClients.userCodeHash), expired)).run();
}

export class CliClientService {
  private readonly db: Db;
  private readonly now: () => Date;

  constructor(db: Db, now: () => Date) {
    this.db = db;
    this.now = now;
  }

  request(name: string) {
    const now = this.now();
    const requestedAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + WINDOW_MS).toISOString();
    return this.db.transaction(tx => {
      cleanup(tx, requestedAt);
      const pending = tx.select({ total: count() }).from(cliClients)
        .where(and(isNull(cliClients.approvedAt), isNull(cliClients.deniedAt))).get()!;
      if (pending.total >= 5) throw new AppError(429, 'too_many_authorizations', '已有五个待批准的申请');
      let code = userCode();
      while (tx.select({ id: cliClients.id }).from(cliClients).where(eq(cliClients.userCodeHash, hashToken(code))).get()) code = userCode();
      const deviceCode = randomBytes(32).toString('base64url');
      tx.insert(cliClients).values({ id: newId('cli'), name, deviceCodeHash: hashToken(deviceCode), userCode: code,
        userCodeHash: hashToken(code), requestedAt, expiresAt }).run();
      return { deviceCode, userCode: code, expiresAt, intervalSeconds: 3 };
    });
  }

  poll(deviceCode: string): CliPollResponse {
    const now = this.now().toISOString();
    return this.db.transaction(tx => {
      cleanup(tx, now);
      const row = tx.select().from(cliClients).where(eq(cliClients.deviceCodeHash, hashToken(deviceCode))).get();
      if (!row) return { status: 'expired' };
      if (row.deniedAt) return { status: 'denied' };
      if (!row.approvedAt) return { status: 'pending' };
      const token = randomBytes(32).toString('base64url');
      tx.update(cliClients).set({ tokenHash: hashToken(token), deviceCodeHash: null, userCode: null }).where(eq(cliClients.id, row.id)).run();
      return { status: 'approved', token, client: clientView(row) };
    });
  }

  describe(code: string): CliAuthorization {
    return authorization(lookup(this.db, code, this.now().toISOString()), code);
  }

  approve(code: string, userId: string, permission: CliPermission): CliAuthorization {
    return this.decide(code, { userId, permission, approvedAt: this.now().toISOString() });
  }

  deny(code: string): CliAuthorization {
    return this.decide(code, { deniedAt: this.now().toISOString() });
  }

  private decide(code: string, decision: { userId: string; permission: CliPermission; approvedAt: string } | { deniedAt: string }) {
    return this.db.transaction(tx => {
      const row = lookup(tx, code, this.now().toISOString());
      if (row.approvedAt || row.deniedAt) throw new AppError(409, 'authorization_processed', '这个申请已经处理过');
      tx.update(cliClients).set(decision).where(eq(cliClients.id, row.id)).run();
      return authorization({ ...row, ...decision }, code);
    });
  }

  list(userId: string): CliClient[] {
    const now = this.now().toISOString();
    return this.db.select().from(cliClients).where(eq(cliClients.userId, userId))
      .orderBy(cliClients.approvedAt, cliClients.id).all().filter(row => row.tokenHash || row.expiresAt > now).map(clientView);
  }

  update(userId: string, id: string, patch: CliClientUpdate): CliClient {
    const row = this.db.update(cliClients).set(patch).where(and(eq(cliClients.userId, userId), eq(cliClients.id, id))).returning().get();
    if (!row) throw new AppError(404, 'not_found', '命令行客户端不存在');
    return clientView(row);
  }

  revoke(userId: string, id: string): void {
    const result = this.db.delete(cliClients).where(and(eq(cliClients.userId, userId), eq(cliClients.id, id))).run();
    if (!result.changes) throw new AppError(404, 'not_found', '命令行客户端不存在');
  }

  authenticate(token: string): { client: CliClient; user: User } {
    const match = this.db.select({ row: cliClients, user: { id: users.id, username: users.username } }).from(cliClients)
      .innerJoin(users, eq(users.id, cliClients.userId)).where(eq(cliClients.tokenHash, hashToken(token))).get();
    if (!match) throw new AppError(401, 'unauthorized', '请重新登录命令行客户端');
    const client = clientView(match.row);
    const now = this.now();
    if (!client.lastUsedAt || now.getTime() - Date.parse(client.lastUsedAt) >= 60_000) {
      client.lastUsedAt = now.toISOString();
      this.db.update(cliClients).set({ lastUsedAt: client.lastUsedAt }).where(eq(cliClients.id, client.id)).run();
    }
    return { client, user: match.user };
  }
}
