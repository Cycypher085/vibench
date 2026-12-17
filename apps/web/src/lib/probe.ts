// The probe page (/probe on the hosted page; tmp brief 决定 14, kb/plans/2026-10-29-hosted-pwa-relay/index.md
// 风险 2): whether a passkey can be made and used, and Web Push subscribed, on this domain and in the
// home screen app, before pairing is built on them. It runs in the browser only, with no host and no
// server: the challenge is made in the page and checked there, and the results stay on the page.
// Here: what it asks the browser for, how it reads the answers, and how it says them, on the page and
// in the text it copies. src/hosted/probe-browser.ts asks the browser.

/** What the page reads of where it runs. */
export interface ProbeEnvironment {
  origin: string;
  /** The passkey's relying party: this page's host name (the options leave rp.id out). */
  rpId: string;
  userAgent: string;
  maxTouchPoints: number;
  /** Opened from the home screen (display-mode: standalone, or iOS's navigator.standalone). */
  standalone: boolean;
  /** PublicKeyCredential and navigator.credentials. */
  webauthn: boolean;
  /** A service worker, PushManager and Notification. */
  push: boolean;
}

export type ProbePermission = NotificationPermission | 'unsupported';

/** The flags byte of authenticator data. */
export interface AuthenticatorFlags {
  userPresent: boolean;
  userVerified: boolean;
  /** The passkey may be synced (iCloud Keychain); `backedUp`: it is. */
  backupEligible: boolean;
  backedUp: boolean;
}

export interface CreatedPasskey {
  /** base64url of rawId. */
  id: string;
  rawId: ArrayBuffer;
  attachment: string | null;
  transports: string[];
  /** Undefined where the browser does not give the authenticator data back. */
  flags?: AuthenticatorFlags;
  /** SPKI, to check the login's signature; undefined where the browser does not give it. */
  publicKey?: ArrayBuffer;
  algorithm?: number;
}

export interface ClientDataCheck {
  challenge: boolean;
  origin: boolean;
  type: boolean;
}

type SignatureCheck = 'valid' | 'invalid' | 'unsupported' | 'unchecked';

export interface UsedPasskey {
  id: string;
  /** Null when no passkey was made on this page: the system offered the domain's own. */
  sameAsCreated: boolean | null;
  flags: AuthenticatorFlags;
  clientData: ClientDataCheck;
  signature: SignatureCheck;
}

export type PushOutcome =
  | { kind: 'subscribed'; host: string; unsubscribed: boolean }
  | { kind: 'existing'; host: string };

/**
 * cancelled: the user closed the sheet, or it timed out (WebAuthn does not tell them apart); exists:
 * this authenticator holds one already; unsupported; security: the domain is not allowed; other.
 */
export interface CeremonyFailure {
  kind: 'cancelled' | 'exists' | 'unsupported' | 'security' | 'other';
  name: string;
  message: string;
}

export type ProbeStep<T> = { ok: true; value: T } | { ok: false; failure: CeremonyFailure };

export type Row = [label: string, value: string];

/** The test passkey's user: one per device, so another probe replaces it rather than adding one. */
const PROBE_USER_ID = new TextEncoder().encode('vibench-probe-v1');
export const PROBE_USER_NAME = 'Vibench 探测（可删除）';

const ES256 = -7;
const RS256 = -257;
const TIMEOUT_MS = 120_000;

/** A new passkey on this domain (no rp.id: the page's own host), findable without a user name. */
export function creationOptions(challenge: Uint8Array<ArrayBuffer>): PublicKeyCredentialCreationOptions {
  return {
    rp: { name: 'Vibench 探测' },
    user: { id: PROBE_USER_ID, name: PROBE_USER_NAME, displayName: PROBE_USER_NAME },
    challenge,
    pubKeyCredParams: [
      { type: 'public-key', alg: ES256 },
      { type: 'public-key', alg: RS256 },
    ],
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' },
    attestation: 'none',
    timeout: TIMEOUT_MS,
  };
}

/** A login with the passkey made on this page, or with whichever of the domain's the system offers. */
export function requestOptions(
  challenge: Uint8Array<ArrayBuffer>,
  credentialId?: ArrayBuffer,
): PublicKeyCredentialRequestOptions {
  return {
    challenge,
    allowCredentials: credentialId ? [{ type: 'public-key', id: credentialId }] : [],
    userVerification: 'preferred',
    timeout: TIMEOUT_MS,
  };
}

export interface ClientData {
  type: string;
  challenge: string;
  origin: string;
}

export function readClientData(json: ArrayBuffer): ClientData {
  const data = JSON.parse(new TextDecoder().decode(json)) as Partial<ClientData> | null;
  if (typeof data?.type !== 'string' || typeof data.challenge !== 'string' || typeof data.origin !== 'string') {
    throw new Error('clientDataJSON lacks its type, challenge or origin');
  }
  return { type: data.type, challenge: data.challenge, origin: data.origin };
}

export function checkClientData(
  data: ClientData,
  expected: { challenge: Uint8Array; origin: string; type: 'webauthn.create' | 'webauthn.get' },
): ClientDataCheck {
  return {
    challenge: data.challenge === base64url(expected.challenge),
    origin: data.origin === expected.origin,
    type: data.type === expected.type,
  };
}

export function authenticatorFlags(data: ArrayBuffer): AuthenticatorFlags {
  const bytes = new Uint8Array(data);
  if (bytes.length < 37) throw new Error('Authenticator data is shorter than 37 bytes');
  const flags = bytes[32]!;
  return {
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0,
    backupEligible: (flags & 0x08) !== 0,
    backedUp: (flags & 0x10) !== 0,
  };
}

/** base64url without padding. */
export function base64url(data: ArrayBuffer | Uint8Array): string {
  let binary = '';
  for (const byte of new Uint8Array(data)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** An ECDSA P-256 signature as an authenticator sends it (DER), as WebCrypto takes it (r || s). */
export function rawSignature(der: Uint8Array): Uint8Array<ArrayBuffer> {
  if (der[0] !== 0x30) throw new Error('Not a DER sequence');
  const raw = new Uint8Array(64);
  let at = 2;
  for (const half of [0, 32]) {
    if (der[at] !== 0x02) throw new Error('Not a DER integer');
    const length = der[at + 1]!;
    let value = der.subarray(at + 2, at + 2 + length);
    while (value.length > 32 && value[0] === 0) value = value.subarray(1);
    if (value.length > 32) throw new Error('A DER integer longer than 32 bytes');
    raw.set(value, half + 32 - value.length);
    at += 2 + length;
  }
  return raw;
}

/** The login's signature checked with the public key the passkey was made with. */
export async function verifyAssertion(assertion: {
  publicKey: ArrayBuffer;
  algorithm: number;
  authenticatorData: ArrayBuffer;
  clientDataJSON: ArrayBuffer;
  signature: ArrayBuffer;
}): Promise<'valid' | 'invalid' | 'unsupported'> {
  if (assertion.algorithm !== ES256 && assertion.algorithm !== RS256) return 'unsupported';
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', assertion.clientDataJSON));
  const data = new Uint8Array(assertion.authenticatorData.byteLength + hash.length);
  data.set(new Uint8Array(assertion.authenticatorData));
  data.set(hash, assertion.authenticatorData.byteLength);
  let valid: boolean;
  if (assertion.algorithm === ES256) {
    let signature: Uint8Array<ArrayBuffer>;
    try {
      signature = rawSignature(new Uint8Array(assertion.signature));
    } catch {
      return 'invalid';
    }
    const key = await crypto.subtle.importKey(
      'spki',
      assertion.publicKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, data);
  } else {
    const key = await crypto.subtle.importKey(
      'spki',
      assertion.publicKey,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, assertion.signature, data);
  }
  return valid ? 'valid' : 'invalid';
}

export function ceremonyFailure(error: unknown): CeremonyFailure {
  const named = typeof error === 'object' && error !== null && 'name' in error && 'message' in error;
  const name = named ? String(error.name) : 'Error';
  const message = named ? String(error.message) : String(error);
  const kind =
    name === 'NotAllowedError'
      ? 'cancelled'
      : name === 'InvalidStateError'
        ? 'exists'
        : name === 'NotSupportedError'
          ? 'unsupported'
          : name === 'SecurityError'
            ? 'security'
            : 'other';
  return { kind, name, message };
}

const FAILURE: Record<CeremonyFailure['kind'], string> = {
  cancelled: '取消了，或者超时',
  exists: '这台设备上已经有这把测试通行密钥',
  unsupported: '浏览器不支持',
  security: '域名不允许',
  other: '出错了',
};

/** What went wrong, in the page's words. */
export function failureLabel(failure: CeremonyFailure): string {
  return FAILURE[failure.kind];
}

/** What went wrong and the browser's own words. */
export function failureText(failure: CeremonyFailure): string {
  return `${failureLabel(failure)}：${failure.name}: ${failure.message}`;
}

/** The push service a subscription goes to (web.push.apple.com on an iPhone). */
export function pushServiceHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint;
  }
}

const PERMISSION: Record<ProbePermission, string> = {
  granted: '已允许',
  denied: '已拒绝',
  default: '还没问过',
  unsupported: '没有通知 API',
};

const yes = (value: boolean) => (value ? '是' : '否');

export function environmentRows(
  environment: ProbeEnvironment,
  platform: boolean | null,
  permission: ProbePermission,
): Row[] {
  return [
    ['打开方式', environment.standalone ? '主屏幕 App' : '浏览器标签页'],
    ['网址', environment.origin],
    ['通行密钥 API', environment.webauthn ? '有' : '没有'],
    ['本机验证器', platform === null ? '不知道' : platform ? '可用' : '不可用'],
    ['推送 API', environment.push ? '有' : '没有'],
    ['通知权限', PERMISSION[permission]],
  ];
}

function attachmentText(attachment: string | null): string {
  if (attachment === 'platform') return '本机（platform）';
  if (attachment === 'cross-platform') return '外部（cross-platform）';
  return attachment ?? '没说';
}

function syncText(flags: AuthenticatorFlags): string {
  if (flags.backedUp) return '已同步（可备份，已备份）';
  if (flags.backupEligible) return '可备份，还没备份';
  return '只在这台设备上（不可备份）';
}

function algorithmText(created: CreatedPasskey): string {
  if (created.publicKey === undefined) return '浏览器没给出公钥';
  if (created.algorithm === ES256) return 'ES256（-7）';
  if (created.algorithm === RS256) return 'RS256（-257）';
  return created.algorithm === undefined ? '不知道' : String(created.algorithm);
}

export function createdRows(created: CreatedPasskey): Row[] {
  return [
    ['ID', created.id],
    ['验证器', attachmentText(created.attachment)],
    ['传输方式', created.transports.length ? created.transports.join(', ') : '没说'],
    ['用户验证', created.flags ? yes(created.flags.userVerified) : '不知道'],
    ['同步', created.flags ? syncText(created.flags) : '不知道'],
    ['公钥算法', algorithmText(created)],
  ];
}

const SIGNATURE: Record<SignatureCheck, string> = {
  valid: '用新建时的公钥验证通过',
  invalid: '用新建时的公钥验证没有通过',
  unsupported: '这种算法不在页面里验',
  unchecked: '没有新建时的公钥，没有验',
};

function clientDataText(check: ClientDataCheck): string {
  const wrong = [
    check.challenge ? undefined : '挑战不对',
    check.origin ? undefined : '来源不对',
    check.type ? undefined : '类型不对',
  ].filter((text) => text !== undefined);
  return wrong.length ? wrong.join('、') : '都对';
}

export function usedRows(used: UsedPasskey): Row[] {
  return [
    ['ID', used.id],
    ['是不是刚新建的那把', used.sameAsCreated === null ? '这次没有新建' : yes(used.sameAsCreated)],
    ['挑战、来源、类型', clientDataText(used.clientData)],
    ['签名', SIGNATURE[used.signature]],
    ['用户验证', yes(used.flags.userVerified)],
  ];
}

/** The login went through and what came back checks out. */
export function usedPasses(used: UsedPasskey): boolean {
  const { challenge, origin, type } = used.clientData;
  return challenge && origin && type && used.signature !== 'invalid';
}

export function pushRows(outcome: PushOutcome): Row[] {
  return [
    ['推送服务', outcome.host],
    [
      '订阅',
      outcome.kind === 'existing'
        ? '这台设备已有订阅，没有改动它'
        : outcome.unsubscribed
          ? '成功，已退订'
          : '成功，退订没有成功',
    ],
  ];
}

/** How a step came out, as its heading says it: 通过, 有问题 (went through but did not check out) or 没有通过. */
export function stepVerdict<T>(step: ProbeStep<T>, passes: (value: T) => boolean = () => true): string {
  if (!step.ok) return '没有通过';
  return passes(step.value) ? '通过' : '有问题';
}

export interface ProbeRecord {
  build: string;
  /** When the results were copied, ISO 8601. */
  at: string;
  environment: ProbeEnvironment;
  platform: boolean | null;
  permission: ProbePermission;
  created?: ProbeStep<CreatedPasskey>;
  used?: ProbeStep<UsedPasskey>;
  push?: ProbeStep<PushOutcome>;
}

function stepLine<T>(
  step: ProbeStep<T> | undefined,
  rows: (value: T) => Row[],
  passes?: (value: T) => boolean,
): string {
  if (!step) return '没做';
  if (!step.ok) return `没有通过；${failureText(step.failure)}`;
  return [stepVerdict(step, passes), ...rows(step.value).map(([label, value]) => `${label} ${value}`)].join('；');
}

/** The results as text to paste back to whoever asked for the probe. */
export function probeReport(record: ProbeRecord): string {
  return [
    `Vibench 探测 · 网页构建 ${record.build} · ${record.at}`,
    `设备：${record.environment.userAgent}`,
    ...environmentRows(record.environment, record.platform, record.permission).map(
      ([label, value]) => `${label}：${value}`,
    ),
    `新建测试通行密钥：${stepLine(record.created, createdRows)}`,
    `用测试通行密钥登录：${stepLine(record.used, usedRows, usedPasses)}`,
    `推送：${stepLine(record.push, pushRows)}`,
  ].join('\n');
}
