import { describe, expect, it } from 'vitest';
import {
  authenticatorFlags,
  base64url,
  ceremonyFailure,
  checkClientData,
  createdRows,
  creationOptions,
  environmentRows,
  failureText,
  PROBE_USER_NAME,
  probeReport,
  pushRows,
  pushServiceHost,
  rawSignature,
  readClientData,
  requestOptions,
  usedRows,
  verifyAssertion,
  type CreatedPasskey,
  type ProbeEnvironment,
  type UsedPasskey,
} from '../src/lib/probe.ts';

// The probe page (brief 决定 14, 总 plan 风险 2): in the browser only, it creates a test passkey on this
// domain and logs in with it once, and subscribes to Web Push once with a key made in the page. What it
// asks the browser for and how it reads and says the answers, without a host or a server.

const encoder = new TextEncoder();
const bytes = (...values: number[]) => new Uint8Array(values);

const IPHONE_APP: ProbeEnvironment = {
  origin: 'https://app.vibench.dev',
  rpId: 'app.vibench.dev',
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  maxTouchPoints: 5,
  standalone: true,
  webauthn: true,
  push: true,
};

describe('新建和登录时向浏览器要什么', () => {
  it('新建：当前域名（不写 rp.id）、固定的测试用户、可被发现、用户验证尽量要', () => {
    const challenge = bytes(1, 2, 3);
    const options = creationOptions(challenge);
    expect(options.rp).toEqual({ name: 'Vibench 探测' });
    expect(options.challenge).toBe(challenge);
    expect(new TextDecoder().decode(options.user.id as Uint8Array)).toBe('vibench-probe-v1');
    expect(options.user.name).toBe(PROBE_USER_NAME);
    expect(PROBE_USER_NAME).toContain('可删除');
    expect(options.pubKeyCredParams.map((param) => param.alg)).toEqual([-7, -257]);
    expect(options.authenticatorSelection).toEqual({
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'preferred',
    });
    expect(options.attestation).toBe('none');
  });

  it('登录：新建过就只许那一把，没新建过就让系统列出这个域名下已有的', () => {
    const id = bytes(9, 9).buffer;
    expect(requestOptions(bytes(4), id).allowCredentials).toEqual([{ type: 'public-key', id }]);
    expect(requestOptions(bytes(4)).allowCredentials).toEqual([]);
    expect(requestOptions(bytes(4))).not.toHaveProperty('rpId');
  });
});

describe('读回答', () => {
  it('clientDataJSON：挑战、来源、类型分别核对', () => {
    const challenge = bytes(250, 251, 252, 253);
    const json = encoder.encode(
      JSON.stringify({ type: 'webauthn.get', challenge: base64url(challenge), origin: 'https://app.vibench.dev' }),
    );
    const data = readClientData(json.buffer);
    expect(checkClientData(data, { challenge, origin: 'https://app.vibench.dev', type: 'webauthn.get' })).toEqual({
      challenge: true,
      origin: true,
      type: true,
    });
    expect(
      checkClientData(data, { challenge: bytes(1), origin: 'https://evil.example', type: 'webauthn.create' }),
    ).toEqual({
      challenge: false,
      origin: false,
      type: false,
    });
    expect(() => readClientData(encoder.encode('not json').buffer)).toThrow();
  });

  it('base64url 不补等号，用 - 和 _', () => {
    expect(base64url(bytes(250, 251, 252, 253))).toBe('-vv8_Q');
    expect(base64url(new Uint8Array().buffer)).toBe('');
  });

  it('authenticatorData 的 flags：在场、验证、可备份、已备份', () => {
    const data = new Uint8Array(37);
    data[32] = 0x01 | 0x04 | 0x08 | 0x10;
    expect(authenticatorFlags(data.buffer)).toEqual({
      userPresent: true,
      userVerified: true,
      backupEligible: true,
      backedUp: true,
    });
    data[32] = 0x01;
    expect(authenticatorFlags(data.buffer)).toEqual({
      userPresent: true,
      userVerified: false,
      backupEligible: false,
      backedUp: false,
    });
    expect(() => authenticatorFlags(new Uint8Array(10).buffer)).toThrow();
  });
});

/** ECDSA's raw r || s as the DER sequence an authenticator sends. */
function der(raw: Uint8Array): Uint8Array {
  const integer = (part: Uint8Array) => {
    let start = 0;
    while (start < part.length - 1 && part[start] === 0) start++;
    const trimmed = part.subarray(start);
    const body = trimmed[0]! & 0x80 ? Uint8Array.of(0, ...trimmed) : trimmed;
    return Uint8Array.of(0x02, body.length, ...body);
  };
  const r = integer(raw.subarray(0, 32));
  const s = integer(raw.subarray(32));
  return Uint8Array.of(0x30, r.length + s.length, ...r, ...s);
}

async function signed(algorithm: 'ES256' | 'RS256') {
  const params =
    algorithm === 'ES256'
      ? { name: 'ECDSA', namedCurve: 'P-256' }
      : { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: bytes(1, 0, 1), hash: 'SHA-256' };
  const keys = (await crypto.subtle.generateKey(params, true, ['sign', 'verify'])) as CryptoKeyPair;
  const authenticatorData = new Uint8Array(37).fill(7);
  const clientDataJSON = encoder.encode('{"type":"webauthn.get"}');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataJSON));
  const message = Uint8Array.of(...authenticatorData, ...hash);
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      algorithm === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5',
      keys.privateKey,
      message,
    ),
  );
  return {
    publicKey: await crypto.subtle.exportKey('spki', keys.publicKey),
    algorithm: algorithm === 'ES256' ? -7 : -257,
    authenticatorData: authenticatorData.buffer,
    clientDataJSON: clientDataJSON.buffer,
    signature: (algorithm === 'ES256' ? der(signature) : signature).buffer as ArrayBuffer,
  };
}

describe('用新建时的公钥验签', () => {
  it('DER 的 ECDSA 签名转成 r || s，去掉补位的 0、短的左边补 0', () => {
    const raw = new Uint8Array(64);
    raw.fill(0x81, 0, 32);
    raw[32] = 0;
    raw.fill(0x05, 33);
    expect(rawSignature(der(raw))).toEqual(raw);
    expect(() => rawSignature(bytes(0x31, 0))).toThrow();
  });

  it('ES256 和 RS256 的签名验证通过，改了一个字节就不通过', async () => {
    for (const algorithm of ['ES256', 'RS256'] as const) {
      const assertion = await signed(algorithm);
      expect(await verifyAssertion(assertion), algorithm).toBe('valid');
      const tampered = new Uint8Array(assertion.authenticatorData.slice(0));
      tampered[0] = 8;
      expect(await verifyAssertion({ ...assertion, authenticatorData: tampered.buffer }), algorithm).toBe('invalid');
    }
  });

  it('别的算法不在页面里验', async () => {
    const assertion = await signed('ES256');
    expect(await verifyAssertion({ ...assertion, algorithm: -8 })).toBe('unsupported');
  });
});

describe('失败归成哪一种', () => {
  it('取消、已经有了、不支持、域名不允许，其余原样', () => {
    expect(
      ceremonyFailure(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError')),
    ).toMatchObject({ kind: 'cancelled' });
    expect(ceremonyFailure(new DOMException('exists', 'InvalidStateError'))).toMatchObject({ kind: 'exists' });
    expect(ceremonyFailure(new DOMException('nope', 'NotSupportedError'))).toMatchObject({ kind: 'unsupported' });
    expect(ceremonyFailure(new DOMException('bad rp', 'SecurityError'))).toMatchObject({ kind: 'security' });
    expect(ceremonyFailure(new TypeError('boom'))).toEqual({ kind: 'other', name: 'TypeError', message: 'boom' });
    expect(ceremonyFailure('weird')).toEqual({ kind: 'other', name: 'Error', message: 'weird' });
  });

  it('说法里带上浏览器给的名字和原文', () => {
    const failure = ceremonyFailure(new DOMException('bad rp', 'SecurityError'));
    expect(failureText(failure)).toBe('域名不允许：SecurityError: bad rp');
    expect(failureText(ceremonyFailure(new DOMException('x', 'NotAllowedError')))).toBe(
      '取消了，或者超时：NotAllowedError: x',
    );
  });
});

describe('推送服务的域名', () => {
  it('只取订阅地址的主机名', () => {
    expect(pushServiceHost('https://web.push.apple.com/QGuQyavXutnMH6cBG?x=1')).toBe('web.push.apple.com');
    expect(pushServiceHost('https://fcm.googleapis.com/fcm/send/abc')).toBe('fcm.googleapis.com');
    expect(pushServiceHost('nonsense')).toBe('nonsense');
  });
});

const CREATED: CreatedPasskey = {
  id: 'AbCdEfGh1234',
  rawId: bytes(1, 2).buffer,
  attachment: 'platform',
  transports: ['hybrid', 'internal'],
  flags: { userPresent: true, userVerified: true, backupEligible: true, backedUp: true },
  publicKey: bytes(1).buffer,
  algorithm: -7,
};

const USED: UsedPasskey = {
  id: 'AbCdEfGh1234',
  sameAsCreated: true,
  flags: { userPresent: true, userVerified: true, backupEligible: true, backedUp: true },
  clientData: { challenge: true, origin: true, type: true },
  signature: 'valid',
};

describe('页面和复制的结果说同样的话', () => {
  it('运行环境', () => {
    expect(environmentRows(IPHONE_APP, true, 'default')).toEqual([
      ['打开方式', '主屏幕 App'],
      ['网址', 'https://app.vibench.dev'],
      ['通行密钥 API', '有'],
      ['本机验证器', '可用'],
      ['推送 API', '有'],
      ['通知权限', '还没问过'],
    ]);
    const tab = { ...IPHONE_APP, standalone: false, webauthn: false, push: false };
    expect(environmentRows(tab, null, 'unsupported')).toEqual([
      ['打开方式', '浏览器标签页'],
      ['网址', 'https://app.vibench.dev'],
      ['通行密钥 API', '没有'],
      ['本机验证器', '不知道'],
      ['推送 API', '没有'],
      ['通知权限', '没有通知 API'],
    ]);
  });

  it('新建的通行密钥', () => {
    expect(createdRows(CREATED)).toEqual([
      ['ID', 'AbCdEfGh1234'],
      ['验证器', '本机（platform）'],
      ['传输方式', 'hybrid, internal'],
      ['用户验证', '是'],
      ['同步', '已同步（可备份，已备份）'],
      ['公钥算法', 'ES256（-7）'],
    ]);
    expect(
      createdRows({
        ...CREATED,
        attachment: null,
        transports: [],
        flags: undefined,
        publicKey: undefined,
        algorithm: undefined,
      }),
    ).toEqual([
      ['ID', 'AbCdEfGh1234'],
      ['验证器', '没说'],
      ['传输方式', '没说'],
      ['用户验证', '不知道'],
      ['同步', '不知道'],
      ['公钥算法', '浏览器没给出公钥'],
    ]);
  });

  it('登录的结果', () => {
    expect(usedRows(USED)).toEqual([
      ['ID', 'AbCdEfGh1234'],
      ['是不是刚新建的那把', '是'],
      ['挑战、来源、类型', '都对'],
      ['签名', '用新建时的公钥验证通过'],
      ['用户验证', '是'],
    ]);
    const other = {
      ...USED,
      sameAsCreated: null,
      clientData: { challenge: true, origin: false, type: true },
      signature: 'unchecked' as const,
    };
    expect(usedRows(other)).toEqual([
      ['ID', 'AbCdEfGh1234'],
      ['是不是刚新建的那把', '这次没有新建'],
      ['挑战、来源、类型', '来源不对'],
      ['签名', '没有新建时的公钥，没有验'],
      ['用户验证', '是'],
    ]);
  });

  it('推送', () => {
    expect(pushRows({ kind: 'subscribed', host: 'web.push.apple.com', unsubscribed: true })).toEqual([
      ['推送服务', 'web.push.apple.com'],
      ['订阅', '成功，已退订'],
    ]);
    expect(pushRows({ kind: 'existing', host: 'web.push.apple.com' })).toEqual([
      ['推送服务', 'web.push.apple.com'],
      ['订阅', '这台设备已有订阅，没有改动它'],
    ]);
  });

  it('复制的结果：构建号、时间、环境、三步各一行；没做的写没做', () => {
    const text = probeReport({
      build: 'dev',
      at: '2026-10-29T12:00:00.000Z',
      environment: IPHONE_APP,
      platform: true,
      permission: 'granted',
      created: { ok: true, value: CREATED },
      used: { ok: false, failure: ceremonyFailure(new DOMException('x', 'NotAllowedError')) },
    });
    expect(text.split('\n')).toEqual([
      'Vibench 探测 · 网页构建 dev · 2026-10-29T12:00:00.000Z',
      `设备：${IPHONE_APP.userAgent}`,
      '打开方式：主屏幕 App',
      '网址：https://app.vibench.dev',
      '通行密钥 API：有',
      '本机验证器：可用',
      '推送 API：有',
      '通知权限：已允许',
      '新建测试通行密钥：通过；ID AbCdEfGh1234；验证器 本机（platform）；传输方式 hybrid, internal；用户验证 是；同步 已同步（可备份，已备份）；公钥算法 ES256（-7）',
      '用测试通行密钥登录：没有通过；取消了，或者超时：NotAllowedError: x',
      '推送：没做',
    ]);
  });
});
