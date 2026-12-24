import { createHash, randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { passkeyUserHandle } from '@vibench/connection/passkey';
import type {
  Passkey,
  PasskeyLink,
  PasskeyLinkState,
  PasskeyLoginRefusal,
  PasskeyVerification,
  WebAuthnJSON,
} from '@vibench/http';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { logins, passkeyLinks, passkeys, pushSubscriptions, users } from '../db/schema.ts';
import { isBlank } from '../domain/text.ts';
import { AppError, invalidRequest, notFound } from '../errors.ts';
import { newId } from '../ids.ts';
import type { HostPairingState } from '../relay/host.ts';
import type { ChallengeStore } from './challenges.ts';
import { rpOf } from './ingress.ts';
import { pairingIdentity, pairingUrl, type PairingHostIdentity } from './pairing.ts';
import { PASSKEY_VERIFICATION_WINDOW_MS, type Authenticated, type AuthService, type LoginResult, type PasskeyScope } from './service.ts';

/**
 * Pairing links and the passkeys of the one account. A link belongs to the host identity it was made
 * for; a passkey to the web origin (RP) and host ID it was registered with, and logs in only while
 * both are still the current ones. Links are persisted so the CLI and the Server revoke each other.
 */
export class PasskeyService {
  private readonly db: Db;
  private readonly config: Config;
  private readonly now: () => Date;
  private readonly auth: AuthService;
  private readonly challenges: ChallengeStore;
  private readonly host: () => HostPairingState;

  constructor(
    db: Db,
    config: Config,
    now: () => Date,
    auth: AuthService,
    challenges: ChallengeStore,
    host: () => HostPairingState,
  ) {
    this.db = db;
    this.config = config;
    this.now = now;
    this.auth = auth;
    this.challenges = challenges;
    this.host = host;
  }

  /** The passkeys a device-channel login may come from now; null when none can. */
  scope(): PasskeyScope | null {
    const rp = rpOf(this.config);
    const { hostId } = this.host();
    return rp && hostId ? { rpId: rp.rpId, hostId } : null;
  }

  async loginOptions(binding: string) {
    const { rpId } = this.rp();
    const options = await generateAuthenticationOptions({
      rpID: rpId,
      userVerification: 'required',
      challenge: Buffer.from(this.challenges.issue({ purpose: 'login' }, binding), 'base64url'),
    });
    return options;
  }

  async login(response: WebAuthnJSON, binding: string): Promise<LoginResult> {
    const { origin } = this.rp();
    const scope = this.scope();
    const row =
      typeof response.id === 'string' && scope
        ? this.db
            .select()
            .from(passkeys)
            .where(
              and(
                eq(passkeys.credentialId, response.id),
                eq(passkeys.rpId, scope.rpId),
                eq(passkeys.hostId, scope.hostId),
              ),
            )
            .get()
        : undefined;
    if (!row || !scope) throw await this.notHere(response, scope);
    let challenge = '';
    let verification;
    // Library validation errors are client authentication failures; storage errors remain server errors.
    try {
      verification = await verifyAuthenticationResponse({
        response: response as unknown as AuthenticationResponseJSON,
        expectedChallenge: (value) => {
          challenge = value;
          return this.challenges.check(value, 'login', binding) !== undefined;
        },
        expectedOrigin: origin,
        expectedRPID: scope.rpId,
        requireUserVerification: true,
        credential: { id: row.credentialId, publicKey: new Uint8Array(row.publicKey), counter: row.counter },
      });
    } catch {
      throw failed();
    }
    if (!verification.verified) throw failed();
    // Discoverable logins name the user: it has to be the handle this passkey was made with.
    if ((response as unknown as AuthenticationResponseJSON).response.userHandle !== row.userHandle) throw failed();
    const user = this.user();
    return this.db.transaction((tx) => {
      // Verification yields. Recheck deletion, counter and host identity so an in-flight assertion cannot resurrect a login.
      const current = tx.select().from(passkeys).where(eq(passkeys.id, row.id)).get();
      const now = this.scope();
      const info = verification.authenticationInfo;
      if (
        !current ||
        current.counter !== row.counter ||
        !now ||
        current.hostId !== now.hostId ||
        current.rpId !== now.rpId
      )
        throw failed();
      if (!this.challenges.consume(challenge, 'login', binding)) throw failed();
      tx.update(passkeys)
        .set({
          counter: info.newCounter,
          lastUsedAt: this.now().toISOString(),
          backedUp: info.credentialBackedUp,
          deviceType: info.credentialDeviceType,
        })
        .where(eq(passkeys.id, row.id))
        .run();
      return { user, token: this.auth.startLogin(row.userId, row.id) };
    });
  }

  /** For the login's own key to verify its user again (B-O1); the challenge is bound to the login. */
  async verifyOptions(login: Authenticated) {
    const key = this.loginKey(login);
    return generateAuthenticationOptions({
      rpID: key.rpId,
      userVerification: 'required',
      allowCredentials: [{ id: key.credentialId, transports: key.transports }],
      challenge: Buffer.from(this.challenges.issue({ purpose: 'verify' }, login.loginHash), 'base64url'),
    });
  }

  /**
   * The key this login was made with verified its user just now: sensitive operations are allowed for
   * the next five minutes. Any other key, a challenge of another login or purpose, or no user
   * verification is passkey_failed, and nothing is written.
   */
  async verify(login: Authenticated, response: WebAuthnJSON): Promise<PasskeyVerification> {
    const { origin } = this.rp();
    const key = this.loginKey(login);
    if (response.id !== key.credentialId) throw failed();
    let challenge = '';
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: response as unknown as AuthenticationResponseJSON,
        expectedChallenge: (value) => {
          challenge = value;
          return this.challenges.check(value, 'verify', login.loginHash) !== undefined;
        },
        expectedOrigin: origin,
        expectedRPID: key.rpId,
        requireUserVerification: true,
        credential: { id: key.credentialId, publicKey: new Uint8Array(key.publicKey), counter: key.counter },
      });
    } catch {
      throw failed();
    }
    if (!verification.verified) throw failed();
    // The key was named in the options, so a handle is not needed to find it; one that is there must match.
    const handle = (response as unknown as AuthenticationResponseJSON).response.userHandle;
    if (handle && handle !== key.userHandle) throw failed();
    return this.db.transaction((tx) => {
      // As in login: the key may have been deleted, used elsewhere or left with its host meanwhile.
      const current = tx.select().from(passkeys).where(eq(passkeys.id, key.id)).get();
      const scope = this.scope();
      const still = tx.select({ passkeyId: logins.passkeyId }).from(logins).where(eq(logins.tokenHash, login.loginHash)).get();
      if (
        !current ||
        current.counter !== key.counter ||
        !scope ||
        current.hostId !== scope.hostId ||
        current.rpId !== scope.rpId ||
        still?.passkeyId !== key.id
      )
        throw failed();
      if (!this.challenges.consume(challenge, 'verify', login.loginHash)) throw failed();
      const now = this.now();
      const info = verification.authenticationInfo;
      tx.update(passkeys)
        .set({
          counter: info.newCounter,
          lastUsedAt: now.toISOString(),
          backedUp: info.credentialBackedUp,
          deviceType: info.credentialDeviceType,
        })
        .where(eq(passkeys.id, key.id))
        .run();
      tx.update(logins).set({ verifiedAt: now.toISOString() }).where(eq(logins.tokenHash, login.loginHash)).run();
      return { verifiedUntil: new Date(now.getTime() + PASSKEY_VERIFICATION_WINDOW_MS).toISOString() };
    });
  }

  /** A new 15-minute link for this host; the previous unused ones are revoked in the same transaction. */
  createLink(): PasskeyLink {
    const identity = pairingIdentity(this.host(), this.config);
    this.user();
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 15 * 60_000).toISOString();
    this.db.transaction((tx) => {
      tx.update(passkeyLinks)
        .set({ revokedAt: createdAt })
        .where(and(isNull(passkeyLinks.usedAt), isNull(passkeyLinks.revokedAt), gt(passkeyLinks.expiresAt, createdAt)))
        .run();
      tx.insert(passkeyLinks)
        .values({
          id: newId('pkl'),
          tokenHash: hash(token),
          createdAt,
          expiresAt,
          hostId: identity.hostId,
          hostPublicKey: identity.publicKey,
        })
        .run();
    });
    return { url: pairingUrl(identity, token), expiresAt };
  }

  /** Only a valid token learns the host's name, as the host itself reports it. */
  linkState(token: string): PasskeyLinkState {
    const identity = pairingIdentity(this.host(), this.config);
    const link = this.link(token, identity);
    return {
      expiresAt: link.expiresAt,
      host: { id: identity.hostId, name: this.config.hostName, publicKey: identity.publicKey },
    };
  }

  async registerOptions(token: string, binding: string) {
    const identity = pairingIdentity(this.host(), this.config);
    const link = this.link(token, identity);
    const user = this.user();
    // The name is only for the system's passkey picker, which may list keys of several hosts on one RP.
    const label = `${user.username} @ ${this.config.hostName}`;
    const options = await generateRegistrationOptions({
      challenge: Buffer.from(this.challenges.issue({ purpose: 'register', linkId: link.id }, binding), 'base64url'),
      rpName: this.config.passkeyDisplayName ?? 'Vibench',
      rpID: identity.rpId,
      userID: new Uint8Array(Buffer.from(await passkeyUserHandle(identity.hostId, user.id), 'base64url')),
      userName: label,
      userDisplayName: label,
      excludeCredentials: this.db
        .select()
        .from(passkeys)
        .where(and(eq(passkeys.rpId, identity.rpId), eq(passkeys.hostId, identity.hostId)))
        .all()
        .map((row) => ({ id: row.credentialId })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    return options;
  }

  async register(token: string, name: string, response: WebAuthnJSON, binding: string): Promise<LoginResult> {
    const identity = pairingIdentity(this.host(), this.config);
    const link = this.link(token, identity);
    validateName(name);
    let challenge = '';
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: response as unknown as RegistrationResponseJSON,
        expectedChallenge: (value) => {
          challenge = value;
          return this.challenges.check(value, 'register', binding)?.linkId === link.id;
        },
        expectedOrigin: identity.origin,
        expectedRPID: identity.rpId,
        requireUserVerification: true,
      });
    } catch {
      throw failed();
    }
    if (!verification.verified) throw failed();
    const info = verification.registrationInfo;
    const user = this.user();
    const handle = await passkeyUserHandle(identity.hostId, user.id);
    return this.db.transaction((tx) => {
      // A second request, the CLI or a host change may have consumed/revoked the link while verification was in flight.
      const current = pairingIdentity(this.host(), this.config);
      this.link(token, current);
      if (
        current.hostId !== identity.hostId ||
        current.publicKey !== identity.publicKey ||
        current.rpId !== identity.rpId
      )
        throw linkRevoked();
      if (tx.select().from(passkeys).where(eq(passkeys.credentialId, info.credential.id)).get()) {
        throw new AppError(409, 'passkey_exists', '这台设备已经添加过通行密钥');
      }
      if (!this.challenges.consume(challenge, 'register', binding)) throw failed();
      const id = newId('pk');
      const createdAt = this.now().toISOString();
      tx.insert(passkeys)
        .values({
          id,
          userId: user.id,
          credentialId: info.credential.id,
          publicKey: Buffer.from(info.credential.publicKey),
          counter: info.credential.counter,
          transports: info.credential.transports ?? [],
          deviceType: info.credentialDeviceType,
          backedUp: info.credentialBackedUp,
          rpId: identity.rpId,
          name,
          createdAt,
          userHandle: handle,
          hostId: identity.hostId,
        })
        .run();
      tx.update(passkeyLinks).set({ usedAt: createdAt, passkeyId: id }).where(eq(passkeyLinks.id, link.id)).run();
      return { user, token: this.auth.startLogin(user.id, id) };
    });
  }

  list(): Passkey[] {
    const scope = this.scope();
    return this.db
      .select()
      .from(passkeys)
      .orderBy(asc(passkeys.createdAt), asc(passkeys.id))
      .all()
      .map((row) => view(row, scope));
  }

  rename(id: string, name: string): Passkey {
    validateName(name);
    const row = this.db.update(passkeys).set({ name }).where(eq(passkeys.id, id)).returning().get();
    if (!row) throw notFound('通行密钥');
    return view(row, this.scope());
  }

  /**
   * Every login made with it, and every push subscription a login with it turned on (on any device),
   * go in the same transaction; its streams close and the retries of those subscriptions are dropped
   * before this returns.
   */
  remove(id: string): void {
    const revoked = this.db.transaction((tx) => {
      const hashes = tx
        .select({ tokenHash: logins.tokenHash })
        .from(logins)
        .where(eq(logins.passkeyId, id))
        .all()
        .map((row) => row.tokenHash);
      const subscriptions = tx
        .delete(pushSubscriptions)
        .where(eq(pushSubscriptions.passkeyId, id))
        .returning({ id: pushSubscriptions.id })
        .all()
        .map((row) => row.id);
      if (!tx.delete(passkeys).where(eq(passkeys.id, id)).returning({ id: passkeys.id }).get())
        throw notFound('通行密钥');
      return { hashes, subscriptions };
    });
    this.auth.revoked({ loginHashes: revoked.hashes, passkeyIds: [id], pushSubscriptionIds: revoked.subscriptions });
  }

  /**
   * A login with a key this host has no usable record of. Every host shares the RP, so the system's
   * picker offers other hosts' keys as well: only one whose handle is this host's current one is gone
   * from here, and that answer names the user so the page can check the handle before it asks the
   * browser to forget the key. The handle is not verified (there is no public key to verify it with);
   * claiming this host's handle only gets back the user ID the handle was made from.
   */
  private async notHere(response: WebAuthnJSON, scope: PasskeyScope | null): Promise<AppError> {
    const body = response.response;
    const claimed = body && typeof body === 'object' ? (body as { userHandle?: unknown }).userHandle : undefined;
    if (scope && typeof claimed === 'string') {
      const user = this.user();
      if (claimed === (await passkeyUserHandle(scope.hostId, user.id)))
        return refused(
          'passkey_unknown',
          '这台设备上没有这台 Mac 能用的通行密钥。在 Mac 上生成配对链接，重新添加。',
          { userId: user.id },
        );
    }
    return refused(
      'passkey_other_host',
      '这把通行密钥不是这台 Mac 的：属于另一台 Mac，或是这台 Mac 重新加入中转之前添加的。再试一次，选这台 Mac 的通行密钥。',
    );
  }

  /** The key a device-channel login was made with, still of the current scope; else the login is gone. */
  private loginKey(login: Authenticated) {
    const scope = this.scope();
    const key =
      login.passkeyId && scope
        ? this.db
            .select()
            .from(passkeys)
            .where(and(eq(passkeys.id, login.passkeyId), eq(passkeys.rpId, scope.rpId), eq(passkeys.hostId, scope.hostId)))
            .get()
        : undefined;
    if (!key) throw new AppError(401, 'unauthorized', '请先登录');
    return key;
  }

  private rp() {
    const rp = rpOf(this.config);
    if (!rp) throw new AppError(503, 'web_origin_missing', '还没有设置托管网页的地址');
    return rp;
  }

  private user() {
    const user = this.db.select({ id: users.id, username: users.username }).from(users).get();
    if (!user) throw new AppError(503, 'user_missing', '请先在 Mac 上创建账号');
    return user;
  }

  /** Used, revoked (including made for another host identity), expired: in that order. */
  private link(token: string, identity: PairingHostIdentity) {
    const link = /^[A-Za-z0-9_-]{43}$/.test(token)
      ? this.db
          .select()
          .from(passkeyLinks)
          .where(eq(passkeyLinks.tokenHash, hash(token)))
          .get()
      : undefined;
    if (!link) throw new AppError(404, 'passkey_link_invalid', '配对链接不对，回到 Mac 上重新生成');
    if (link.usedAt) throw new AppError(410, 'passkey_link_used', '这条配对链接已经用过了');
    if (link.revokedAt || link.hostId !== identity.hostId || link.hostPublicKey !== identity.publicKey)
      throw linkRevoked();
    if (Date.parse(link.expiresAt) <= this.now().getTime())
      throw new AppError(410, 'passkey_link_expired', '这条配对链接已经过期');
    return link;
  }
}

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
function refused(code: PasskeyLoginRefusal, message: string, fields: Record<string, string> = {}): AppError {
  return new AppError(401, code, message, undefined, {}, fields);
}
function failed(): AppError {
  return refused('passkey_failed', '通行密钥验证没有通过，请再试一次');
}
function linkRevoked(): AppError {
  return new AppError(410, 'passkey_link_revoked', '这条配对链接已经失效：被新链接取代，或者这台 Mac 的身份变了');
}
function validateName(name: string): void {
  if (isBlank(name) || [...name].length > 60)
    throw invalidRequest('通行密钥名称不能为空或只有空白，且不能超过 60 个字符');
}
function view(row: typeof passkeys.$inferSelect, scope: PasskeyScope | null): Passkey {
  const usable = Boolean(scope && row.rpId === scope.rpId && row.hostId === scope.hostId);
  return { id: row.id, name: row.name, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt, usable };
}
