import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import type { ClaudeApiCredentialsView, TestClaudeApiCredentialsResult } from '@vibench/http';
import type { ClaudeAuth, ProtocolError } from '@vibench/protocol';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import { eq } from 'drizzle-orm';
import type { WebEventBus } from '../bus.ts';
import type { Db } from '../db/client.ts';
import { claudeApiCredentials } from '../db/schema.ts';
import { AppError } from '../errors.ts';

type CredentialRow = typeof claudeApiCredentials.$inferSelect;
type CredentialStatus = 'ready' | 'missing' | 'unreadable';
type ResolvedKey =
  | { ok: true; apiKey: string; credentialVersion: string }
  | { ok: false; reason: Exclude<CredentialStatus, 'ready'> };

const CLAUDE_API_TRANSPORT_UNPROTECTED: ProtocolError = {
  code: 'claude_api_transport_unprotected',
  message: 'Claude API 需要受保护的 Dispatcher 连接，请检查本机启动配置或子设备的 TLS 入口',
};

function transportError(gateway: DispatcherGateway, deviceId: string): ProtocolError | undefined {
  if (!gateway.isOnline(deviceId)) return { code: 'dispatcher_offline', message: 'Dispatcher 不在线' };
  if (!gateway.supportsClaudeApi(deviceId)) return CLAUDE_API_TRANSPORT_UNPROTECTED;
}

function credentialError(reason: Exclude<CredentialStatus, 'ready'>): ProtocolError {
  return {
    code: 'claude_api_key_missing',
    message: reason === 'unreadable' ? 'Claude API 凭证无法读取，请重新录入' : '请先配置 Claude API Key',
  };
}

export function claudeApiReadiness(
  gateway: DispatcherGateway,
  deviceId: string,
  credentials: ClaudeApiCredentialsService | undefined,
  userId: string | null | undefined,
): ProtocolError | undefined {
  const transport = transportError(gateway, deviceId);
  if (transport) return transport;
  const status = (userId ? credentials?.status(userId) : undefined) ?? 'missing';
  if (status !== 'ready') return credentialError(status);
}

/** Resolve only at an inspect or start boundary. The returned key must go straight into the command. */
export function resolveClaudeApi(
  gateway: DispatcherGateway,
  deviceId: string,
  credentials: ClaudeApiCredentialsService | undefined,
  userId: string | null | undefined,
):
  | { ok: true; claudeAuth: Extract<ClaudeAuth, { mode: 'api_key' }>; version: string }
  | { ok: false; error: ProtocolError } {
  const transport = transportError(gateway, deviceId);
  if (transport) return { ok: false, error: transport };
  const key = userId ? credentials?.resolveKey(userId) : undefined;
  if (!key?.ok) return { ok: false, error: credentialError(key?.reason ?? 'missing') };
  return { ok: true, claudeAuth: { mode: 'api_key', apiKey: key.apiKey }, version: key.credentialVersion };
}

type TestKey = (apiKey: string, signal?: AbortSignal) => Promise<TestClaudeApiCredentialsResult>;

const ENCRYPTION_INFO = 'vibench-claude-api-key-v1';
const EMPTY: ClaudeApiCredentialsView = {
  configured: false,
  keyPreview: null,
  unreadable: false,
  balanceLowAt: null,
  updatedAt: null,
};

export function maskApiKey(apiKey: string): string {
  const characters = [...apiKey];
  if (characters.length <= 11) return '…';
  return `${characters.slice(0, 7).join('')}…${characters.slice(-4).join('')}`;
}

function encryptSecret(secret: string, key: Buffer, owner: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(owner));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

function readSecret<T>(encrypted: string, key: Buffer, owner: string, read: (bytes: Buffer) => T): T {
  const [version, iv, tag, ciphertext, extra] = encrypted.split(':');
  if (version !== 'v1' || !iv || !tag || !ciphertext || extra !== undefined) throw new Error('invalid_ciphertext');
  const nonce = Buffer.from(iv, 'base64url');
  const authTag = Buffer.from(tag, 'base64url');
  if (nonce.length !== 12 || authTag.length !== 16) throw new Error('invalid_ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(authTag);
  const bytes = decipher.update(Buffer.from(ciphertext, 'base64url'));
  try {
    // GCM emits the plaintext in update. final authenticates it before read can use it.
    decipher.final();
    return read(bytes);
  } finally {
    bytes.fill(0);
  }
}

function credentialVersion(row: CredentialRow): string {
  return createHash('sha256').update(row.apiKeyEncrypted).digest('base64url');
}

export class ClaudeApiCredentialsService {
  private readonly key: Buffer;
  private readonly readability = new Map<string, { ciphertext: string; readable: boolean }>();
  private readonly db: Db;
  private readonly bus: WebEventBus;
  private readonly now: () => Date;
  private readonly testKey: TestKey;
  private readonly keyChanged: (userId: string) => void;

  constructor(
    db: Db,
    bus: WebEventBus,
    agentKey: string,
    now: () => Date,
    testKey: TestKey,
    keyChanged = (_userId: string) => {},
  ) {
    this.db = db;
    this.bus = bus;
    this.key = Buffer.from(hkdfSync('sha256', agentKey, '', ENCRYPTION_INFO, 32));
    this.now = now;
    this.testKey = testKey;
    this.keyChanged = keyChanged;
  }

  getView(userId: string): ClaudeApiCredentialsView {
    const row = this.find(userId);
    if (!row) return { ...EMPTY };
    return {
      configured: true,
      keyPreview: row.keyPreview,
      unreadable: !this.isReadable(row),
      balanceLowAt: row.balanceLowAt,
      updatedAt: row.updatedAt,
    };
  }

  status(userId: string): CredentialStatus {
    const row = this.find(userId);
    return !row ? 'missing' : this.isReadable(row) ? 'ready' : 'unreadable';
  }

  resolveKey(userId: string): ResolvedKey {
    return this.resolve(this.find(userId));
  }

  save(userId: string, apiKey: string): ClaudeApiCredentialsView {
    const at = this.now().toISOString();
    const values = {
      apiKeyEncrypted: encryptSecret(apiKey, this.key, userId),
      keyPreview: maskApiKey(apiKey),
      balanceLowAt: null,
      balanceHealthyAt: null,
      updatedAt: at,
    };
    this.db
      .insert(claudeApiCredentials)
      .values({ userId, createdAt: at, ...values })
      .onConflictDoUpdate({ target: claudeApiCredentials.userId, set: values })
      .run();
    this.readability.set(userId, { ciphertext: values.apiKeyEncrypted, readable: true });
    const view = this.publish(userId);
    this.keyChanged(userId);
    return view;
  }

  remove(userId: string): void {
    if (!this.db.delete(claudeApiCredentials).where(eq(claudeApiCredentials.userId, userId)).run().changes) return;
    this.readability.delete(userId);
    this.publish(userId);
    this.keyChanged(userId);
  }

  async test(userId: string, apiKey?: string, signal?: AbortSignal): Promise<TestClaudeApiCredentialsResult> {
    if (apiKey !== undefined) return this.testKey(apiKey, signal);
    const requestedAt = this.now().toISOString();
    const { request, version } = this.testStoredKey(userId, signal);
    const result = await request;
    // Replacement or deletion while a request is in flight cannot affect a later credential.
    if (result.ok) this.clearBalanceLow(userId, requestedAt, version);
    return result;
  }

  private testStoredKey(userId: string, signal?: AbortSignal) {
    const resolved = this.resolveKey(userId);
    if (!resolved.ok) {
      const { code, message } = credentialError(resolved.reason);
      throw new AppError(409, code, message);
    }
    return { request: this.testKey(resolved.apiKey, signal), version: resolved.credentialVersion };
  }

  markBalanceLow(userId: string, at: string, version?: string): void {
    const row = this.findForBalance(userId, at, version);
    if (
      !row ||
      (row.balanceLowAt !== null && at <= row.balanceLowAt) ||
      (row.balanceHealthyAt !== null && at < row.balanceHealthyAt)
    )
      return;
    this.db.update(claudeApiCredentials).set({ balanceLowAt: at }).where(eq(claudeApiCredentials.userId, userId)).run();
    this.publish(userId);
  }

  clearBalanceLow(userId: string, at: string, version?: string): void {
    const row = this.findForBalance(userId, at, version);
    if (
      !row ||
      (row.balanceLowAt !== null && at <= row.balanceLowAt) ||
      (row.balanceHealthyAt !== null && at <= row.balanceHealthyAt)
    )
      return;
    this.db
      .update(claudeApiCredentials)
      .set({ balanceLowAt: null, balanceHealthyAt: at })
      .where(eq(claudeApiCredentials.userId, userId))
      .run();
    if (row.balanceLowAt !== null) this.publish(userId);
  }

  private find(userId: string): CredentialRow | undefined {
    return this.db.select().from(claudeApiCredentials).where(eq(claudeApiCredentials.userId, userId)).get();
  }

  private findForBalance(userId: string, at: string, version?: string): CredentialRow | undefined {
    const row = this.find(userId);
    if (!row || at < row.updatedAt || (version !== undefined && version !== credentialVersion(row))) return;
    return row;
  }

  private resolve(row: CredentialRow | undefined): ResolvedKey {
    if (!row) return { ok: false, reason: 'missing' };
    try {
      return {
        ok: true,
        apiKey: readSecret(row.apiKeyEncrypted, this.key, row.userId, (bytes) => bytes.toString('utf8')),
        credentialVersion: credentialVersion(row),
      };
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
  }

  private isReadable(row: CredentialRow): boolean {
    const cached = this.readability.get(row.userId);
    if (cached?.ciphertext === row.apiKeyEncrypted) return cached.readable;
    let readable = false;
    try {
      readable = readSecret(row.apiKeyEncrypted, this.key, row.userId, () => true);
    } catch {
      // A different host key or damaged ciphertext must still read as unreadable.
    }
    this.readability.set(row.userId, { ciphertext: row.apiKeyEncrypted, readable });
    return readable;
  }

  private publish(userId: string): ClaudeApiCredentialsView {
    const credentials = this.getView(userId);
    this.bus.publish([{ type: 'claude_api.updated', credentials }], userId);
    return credentials;
  }
}
