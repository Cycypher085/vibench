import { passkeyUserHandle } from '@vibench/connection/passkey';
import type { ApiClient } from '@/lib/api/client.ts';
import type { AuthMethods, HostRelayStatus, Passkey, PasskeyLink, PairingOffer, User, WebAuthnJSON } from '@/lib/api/types.ts';
import { pairingUnavailableText } from '@/lib/pairing/host-status.ts';
import { validRelayCode } from '@/lib/pairing/relay-join.ts';
import { bytesBase64url } from '@/lib/tunnel/keys.ts';
import { checkPasskeyName, type WebAuthn } from '@/lib/passkey.ts';
import { apiError, type Stage } from './stage.ts';
import type { World } from './world.ts';

// The account as kb/docs/server-api.md 「登录」 has it: how the page's entrance logs in (the local one
// with the password, a device's tunnel with a passkey), the host's relay status and the one-time
// pairing link, logging in with a passkey and the account's passkeys; and the system's passkey sheet
// that stands in for the browser's (`webauthn`, which storybook/runtime.ts hands the pages). The
// page's entrance is the world's `authMethods`; the relay status is `world.relayStatus` over a
// joined, connected host; a link stands as `world.passkeyLink` says, whatever its token;
// the sheet does what `world.webauthn` says and hands over the passkey this device holds
// (`world.devicePasskey`, the account's first without it). Deleting the passkey the page logged in
// with ends its login, as the server's cascade does: from then on every call that needs a login is
// 401 (`Stage.answer`, `world.loggedOut`).

const LINK_MS = 15 * 60_000;
const SHEET_MS = 120;
/** How long a passkey login's user verification counts for the sensitive operations (the server's PASSKEY_VERIFICATION_WINDOW_MS). */
const VERIFICATION_MS = 5 * 60_000;

/** The server's default for the stories: the local entrance, with the hosted page's address set. */
const LOCAL_METHODS: AuthMethods = {
  ingress: 'local',
  password: true,
  passkey: false,
  webOrigin: 'https://app.vibench.dev',
  accountMissing: false,
};

/** The stories' host: joined to the relay, connected, able to pair. */
const STORY_HOST_ID = `rh_${'G'.repeat(43)}`;
const STORY_HOST_KEY = 'q83vEjRWeJq83vEjRWeJq83vEjRWeJq83vEjRWeJq80';
/** Another Mac on the same web origin (`world.devicePasskeyHost: 'other'`). */
const OTHER_HOST_ID = `rh_${'M'.repeat(43)}`;
const RELAY_URL = 'wss://relay.vibench.dev/ws';

/** The calls that need no login: the login page's and the registration page's. */
export const ANONYMOUS_CALLS: ReadonlySet<keyof ApiClient> = new Set<keyof ApiClient>([
  'login',
  'authMethods',
  'passkeyLoginOptions',
  'passkeyLogin',
  'passkeyLinkState',
  'passkeyRegisterOptions',
  'passkeyRegister',
]);

/** The host's relay status as the world has it: joined, on, connected and able to pair unless it says otherwise. */
function relayStatusOf(stage: Stage): HostRelayStatus {
  const changes = stage.world.relayStatus ?? {};
  if (changes.membership === 'unjoined')
    return {
      host: { id: null, name: 'Atlas' },
      direct: null,
      membership: 'unjoined',
      enabled: false,
      connection: 'stopped',
      pairing: { available: false, reason: 'relay_unjoined' },
      ...changes,
    };
  return {
    host: { id: STORY_HOST_ID, name: 'Atlas' },
    direct: null,
    membership: 'joined',
    enabled: true,
    connection: 'connected',
    pairing: { available: true, reason: null },
    ...changes,
  };
}

export function accountCalls(
  stage: Stage,
): Pick<
  ApiClient,
  | 'login'
  | 'authMethods'
  | 'passkeyLoginOptions'
  | 'passkeyLogin'
  | 'passkeyLinkState'
  | 'passkeyRegisterOptions'
  | 'passkeyRegister'
  | 'listPasskeys'
  | 'renamePasskey'
  | 'deletePasskey'
  | 'createPasskeyLink'
  | 'relayStatus'
  | 'relayJoin'
  | 'passkeyVerifyOptions'
  | 'passkeyVerify'
> {
  return {
    login: (username) =>
      stage.answer('login', () => {
        if (methods(stage).ingress === 'tunnel')
          throw refused(403, 'password_not_allowed', '设备隧道里只能用通行密钥登录');
        return loggedIn(stage, null, username);
      }),
    authMethods: () => stage.answer('authMethods', () => methods(stage)),
    passkeyLoginOptions: () =>
      stage.answer('passkeyLoginOptions', () => {
        const rpId = tunnelRp(stage);
        return { challenge: 'fake-login-challenge', rpId, userVerification: 'required' };
      }),
    passkeyLogin: (response) => {
      stage.passkeyCalls.push({ call: 'login', id: String(response.id) });
      const user = stage.world.user;
      // Started now, so that the answer is scheduled as every other one is.
      const ours = passkeyUserHandle(relayStatusOf(stage).host.id ?? STORY_HOST_ID, user.id);
      const notHeld = new Error('not held');
      return stage
        .answer('passkeyLogin', () => {
          tunnelRp(stage);
          const held = (stage.world.passkeys ?? []).find((passkey) => passkey.id === response.id && passkey.usable);
          if (!held) throw notHeld;
          held.lastUsedAt = stage.now();
          return loggedIn(stage, held.id);
        })
        .catch(async (error: unknown) => {
          if (error !== notHeld) throw error;
          // One of its own it no longer has, by the key's handle; else another Mac's (server-api.md「通行密钥」).
          const handle = (response.response as { userHandle?: unknown } | undefined)?.userHandle;
          if (handle === (await ours))
            throw apiError({
              status: 401,
              code: 'passkey_unknown',
              message: '这台设备上没有这台 Mac 能用的通行密钥。在 Mac 上生成配对链接，重新添加。',
              userId: user.id,
            });
          throw refused(
            401,
            'passkey_other_host',
            '这把通行密钥不是这台 Mac 的：属于另一台 Mac，或是这台 Mac 重新加入中转之前添加的。再试一次，选这台 Mac 的通行密钥。',
          );
        });
    },
    passkeyLinkState: () =>
      stage.answer('passkeyLinkState', () => {
        tunnelRp(stage);
        pairable(stage);
        const status = relayStatusOf(stage);
        return {
          expiresAt: usableLink(stage),
          host: { id: status.host.id ?? STORY_HOST_ID, name: status.host.name, publicKey: STORY_HOST_KEY },
        };
      }),
    passkeyRegisterOptions: (token) => {
      stage.passkeyCalls.push({ call: 'registerOptions', token });
      return stage.answer('passkeyRegisterOptions', () => {
        const rpId = tunnelRp(stage);
        pairable(stage);
        usableLink(stage);
        const user = stage.world.user;
        const name = `${user.username} @ ${relayStatusOf(stage).host.name}`;
        return {
          challenge: 'fake-register-challenge',
          rp: { name: 'Vibench', id: rpId },
          user: { id: 'fake-user-handle', name, displayName: name },
          excludeCredentials: (stage.world.passkeys ?? [])
            .filter((passkey) => passkey.usable)
            .map((passkey) => ({ id: passkey.id, type: 'public-key' })),
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        };
      });
    },
    passkeyRegister: (token, name) => {
      stage.passkeyCalls.push({ call: 'register', token, name });
      return stage.answer('passkeyRegister', () => {
        tunnelRp(stage);
        pairable(stage);
        checkName(name);
        usableLink(stage);
        const passkey: Passkey = {
          id: `pk_${stage.newId()}`,
          name,
          createdAt: stage.now(),
          lastUsedAt: null,
          usable: true,
        };
        (stage.world.passkeys ??= []).push(passkey);
        stage.world.passkeyLink = 'used';
        return loggedIn(stage, passkey.id);
      });
    },
    listPasskeys: () => stage.answer('listPasskeys', () => stage.world.passkeys ?? []),
    renamePasskey: (passkeyId, name) => {
      stage.passkeyCalls.push({ call: 'rename', id: passkeyId, name });
      return stage.answer('renamePasskey', () => {
        checkName(name);
        const held = found(stage, passkeyId);
        held.name = name;
        return held;
      });
    },
    deletePasskey: (passkeyId) => {
      stage.passkeyCalls.push({ call: 'delete', id: passkeyId });
      return stage.answer('deletePasskey', () => {
        requirePasskeyVerification(stage);
        found(stage, passkeyId);
        stage.world.passkeys = stage.world.passkeys!.filter((passkey) => passkey.id !== passkeyId);
        if (stage.world.loginPasskeyId === passkeyId) stage.world.loggedOut = true;
      });
    },
    createPasskeyLink: () => {
      stage.passkeyCalls.push({ call: 'createLink' });
      return stage.answer('createPasskeyLink', (): PasskeyLink => {
        requirePasskeyVerification(stage);
        pairable(stage);
        const { webOrigin } = methods(stage);
        // A new one: the one not used before stops working, which the link this page opens is.
        stage.world.passkeyLink = 'valid';
        const seed = stage.newId();
        const token = bytesBase64url(Uint8Array.from({ length: 32 }, (_, at) => (seed * 31 + at) & 0xff));
        const offer: PairingOffer = {
          format: 1,
          relayUrl: RELAY_URL,
          hostId: relayStatusOf(stage).host.id ?? STORY_HOST_ID,
          hostPublicKey: STORY_HOST_KEY,
          token,
        };
        const json = bytesBase64url(new TextEncoder().encode(JSON.stringify(offer)));
        return { url: `${webOrigin}/#offer=${json}`, expiresAt: linkExpiry(stage) };
      });
    },
    relayStatus: () => stage.answer('relayStatus', () => relayStatusOf(stage)),
    relayJoin: ({ code }) =>
      stage.answer('relayJoin', () => {
        if (methods(stage).ingress !== 'local')
          throw refused(403, 'relay_join_forbidden', '请在这台 Mac 的本机网页上加入中转。');
        if (!validRelayCode(code)) throw refused(400, 'invite_invalid', '准入码无效，请重新复制完整的准入码。');
        const status = relayStatusOf(stage);
        if (status.membership !== 'unjoined')
          throw refused(409, 'already_joined', '这台 Mac 已有登记，请查看中转状态。');
        stage.world.relayStatus = { host: { ...status.host, id: STORY_HOST_ID } };
        return relayStatusOf(stage);
      }),
    passkeyVerifyOptions: () => {
      stage.passkeyCalls.push({ call: 'verifyOptions' });
      return stage.answer('passkeyVerifyOptions', () => {
        const rpId = tunnelRp(stage);
        return {
          challenge: 'fake-verify-challenge',
          allowCredentials: stage.world.loginPasskeyId ? [{ id: stage.world.loginPasskeyId, type: 'public-key' }] : [],
          userVerification: 'required',
          rpId,
        };
      });
    },
    passkeyVerify: (response) => {
      stage.passkeyCalls.push({ call: 'verify', id: String(response.id) });
      return stage.answer('passkeyVerify', () => {
        tunnelRp(stage);
        // Only the key this login was made with proves it.
        if (!stage.world.loginPasskeyId || response.id !== stage.world.loginPasskeyId)
          throw refused(401, 'passkey_failed', '通行密钥验证没有通过，请再试一次');
        stage.world.verifiedAt = stage.now();
        return { verifiedUntil: new Date(Date.parse(stage.world.verifiedAt) + VERIFICATION_MS).toISOString() };
      });
    },
  };
}

/** A passkey login at the Mac's own entrance, which takes the password only (decision 41): the server answers 401. */
export function passkeyLoginHere(world: World): boolean {
  return Boolean(world.loginPasskeyId) && (world.authMethods ?? LOCAL_METHODS).ingress === 'local';
}

/**
 * A sensitive operation (kb/docs/server-api.md「敏感操作与补验」), checked before anything else: a
 * passkey login in a device's tunnel that has not proved its user in five minutes is refused with
 * 403 passkey_verification_required and nothing is done. The password login is never asked.
 */
export function requirePasskeyVerification(stage: Stage): void {
  const { world } = stage;
  if (!world.loginPasskeyId || methods(stage).ingress !== 'tunnel' || world.verifiedAt === undefined) return;
  if (Date.parse(world.verifiedAt) + VERIFICATION_MS > Date.parse(stage.now())) return;
  throw refused(403, 'passkey_verification_required', '这项操作要先用通行密钥验证一次');
}

/** The system's passkey sheet, doing what `world.webauthn` says. */
export function fakeWebAuthn(stage: Stage): WebAuthn {
  return {
    supported: () => stage.world.webauthn !== 'unsupported',
    authenticate: (options) => {
      stage.webauthnCalls.push({ call: 'authenticate', options });
      return sheet(stage, async () => ({
        id: stage.world.devicePasskey ?? stage.world.passkeys?.[0]?.id ?? 'pk_none',
        type: 'public-key',
        response: {
          clientDataJSON: 'fake',
          authenticatorData: 'fake',
          signature: 'fake',
          userHandle: await passkeyUserHandle(
            stage.world.devicePasskeyHost === 'other' ? OTHER_HOST_ID : STORY_HOST_ID,
            stage.world.user.id,
          ),
        },
      }));
    },
    register: (options) => {
      stage.webauthnCalls.push({ call: 'register', options });
      return sheet(stage, () => ({
        id: `cred_${stage.newId()}`,
        type: 'public-key',
        response: { clientDataJSON: 'fake', attestationObject: 'fake' },
      }));
    },
    forget: async (rpId, credentialId) => {
      stage.webauthnCalls.push({ call: 'forget', rpId, credentialId });
    },
  };
}

/** What the sheet does: hand over a passkey, or fail the way the browser library does. */
function sheet(stage: Stage, credential: () => WebAuthnJSON | Promise<WebAuthnJSON>): Promise<WebAuthnJSON> {
  const how = stage.world.webauthn ?? 'ok';
  if (how === 'pending') return new Promise(() => undefined);
  return new Promise((resolve, reject) => {
    stage.later(SHEET_MS, () => {
      if (how === 'cancel')
        return reject(
          sheetError(
            'NotAllowedError',
            'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY',
            'The operation either timed out or was not allowed.',
          ),
        );
      if (how === 'already_registered') {
        return reject(
          sheetError(
            'InvalidStateError',
            'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
            'The authenticator was previously registered',
          ),
        );
      }
      if (how === 'unsupported') return reject(new Error('WebAuthn is not supported in this browser'));
      if (how === 'not_supported')
        return reject(
          new DOMException(
            "Resident credentials or empty 'allowCredentials' lists are not supported at this time.",
            'NotSupportedError',
          ),
        );
      resolve(credential());
    });
  });
}

function sheetError(name: string, code: string, message: string): Error {
  return Object.assign(new Error(message), { name, code });
}

function methods(stage: Stage): AuthMethods {
  return stage.world.authMethods ?? LOCAL_METHODS;
}

/** The hosted page's RP ID; the passkey calls answer only in a device's tunnel, and only with the web origin set. */
function tunnelRp(stage: Stage): string {
  const { ingress, webOrigin } = methods(stage);
  if (ingress !== 'tunnel') throw refused(403, 'tunnel_required', '通行密钥只能经设备隧道使用');
  if (!webOrigin) throw refused(503, 'web_origin_missing', pairingUnavailableText('web_origin_missing'));
  return new URL(webOrigin).hostname;
}

/** The host can pair now, as its relay status says; else the status's reason, with the server's status code. */
function pairable(stage: Stage): void {
  const { pairing } = relayStatusOf(stage);
  if (pairing.available || !pairing.reason) return;
  const status = pairing.reason.startsWith('relay_') ? 409 : 503;
  throw refused(status, pairing.reason, pairingUnavailableText(pairing.reason));
}

/** The link's expiry while it can be used; otherwise why not, as the server checks it. */
function usableLink(stage: Stage): string {
  switch (stage.world.passkeyLink ?? 'valid') {
    case 'used':
      throw refused(410, 'passkey_link_used', '这条配对链接已经用过了');
    case 'revoked':
      throw refused(410, 'passkey_link_revoked', '这条配对链接已经作废');
    case 'expired':
      throw refused(410, 'passkey_link_expired', '这条配对链接已经过期');
    case 'invalid':
      throw refused(404, 'passkey_link_invalid', '配对链接不对，回到 Mac 上重新生成');
    default:
      return linkExpiry(stage);
  }
}

function linkExpiry(stage: Stage): string {
  return new Date(Date.parse(stage.now()) + (stage.world.passkeyLinkMs ?? LINK_MS)).toISOString();
}

function checkName(name: string): void {
  const check = checkPasskeyName(name);
  if (check.ok) return;
  const reason = check.reason ? '通行密钥名称不能超过 60 个字符' : '通行密钥名称不能为空或只有空白';
  throw refused(400, 'invalid_request', `✖ ${reason}\n  → at name`);
}

function found(stage: Stage, passkeyId: string): Passkey {
  const held = stage.world.passkeys?.find((passkey) => passkey.id === passkeyId);
  if (!held) throw refused(404, 'not_found', '通行密钥不存在');
  return held;
}

/** A new login for this page: with a passkey, or the password (null). A passkey login proves its user. */
function loggedIn(stage: Stage, passkeyId: string | null, username?: string): User {
  stage.world.loggedOut = false;
  stage.world.loginPasskeyId = passkeyId;
  stage.world.verifiedAt = stage.now();
  return username === undefined ? stage.world.user : { ...stage.world.user, username };
}

function refused(status: number, code: string, message: string) {
  return apiError({ status, code, message });
}
