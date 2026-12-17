import { describe, expect, it } from 'vitest';
import { cookieHeader, PREAUTH_TTL_MS, readSetCookie } from '../src/lib/tunnel/cookies.ts';

// The cookies the hosted page keeps for the host (tunnel-spec「Web 连接、凭据和错误语义」): only the
// login and the two passkey pre-auth cookies, on their own paths; everything else is dropped.

const NOW = Date.parse('2026-10-29T12:00:00Z');

describe('读 Set-Cookie', () => {
  it('登录 cookie：Path=/，Max-Age 定到期时间', () => {
    expect(
      readSetCookie('vibench_session=tok_1; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Strict', NOW),
    ).toEqual({
      kind: 'session',
      value: 'tok_1',
      expiresAt: NOW + 2592000 * 1000,
    });
  });

  it('Max-Age 优先于 Expires；只有 Expires 时用它', () => {
    const later = 'Thu, 29 Oct 2026 13:00:00 GMT';
    expect(readSetCookie(`vibench_session=t; Expires=${later}; Max-Age=60; Path=/`, NOW)).toMatchObject({
      expiresAt: NOW + 60_000,
    });
    expect(readSetCookie(`vibench_session=t; Expires=${later}; Path=/`, NOW)).toMatchObject({
      expiresAt: Date.parse(later),
    });
  });

  it('Max-Age=0、负数或 Expires 已过：删除，即时生效', () => {
    expect(readSetCookie('vibench_session=; Max-Age=0; Path=/', NOW)).toEqual({ kind: 'session_cleared' });
    expect(readSetCookie('vibench_session=x; Max-Age=-1; Path=/', NOW)).toEqual({ kind: 'session_cleared' });
    expect(readSetCookie('vibench_session=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/', NOW)).toEqual({
      kind: 'session_cleared',
    });
    expect(readSetCookie('vibench_preauth_login=; Max-Age=0; Path=/api/auth/passkey', NOW)).toEqual({
      kind: 'preauth_cleared',
      name: 'vibench_preauth_login',
    });
  });

  it('预认证 cookie：Path=/api/auth/passkey，最多五分钟', () => {
    expect(readSetCookie('vibench_preauth_register=b1; Max-Age=300; Path=/api/auth/passkey; HttpOnly', NOW)).toEqual({
      kind: 'preauth',
      name: 'vibench_preauth_register',
      value: 'b1',
      expiresAt: NOW + PREAUTH_TTL_MS,
    });
    expect(readSetCookie('vibench_preauth_login=b2; Max-Age=86400; Path=/api/auth/passkey', NOW)).toMatchObject({
      expiresAt: NOW + PREAUTH_TTL_MS,
    });
  });

  it('别的名字、带 Domain、路径不对、没有到期的登录 cookie、坏格式：一律不收', () => {
    for (const header of [
      'other=1; Path=/; Max-Age=60',
      'vibench_session=t; Path=/; Domain=vibench.dev; Max-Age=60',
      'vibench_session=t; Path=/api; Max-Age=60',
      'vibench_session=t; Max-Age=60',
      'vibench_session=t; Path=/',
      'vibench_preauth_login=b; Path=/; Max-Age=300',
      'vibench_session=t; Path=/; Max-Age=soon',
      'vibench_session; Path=/; Max-Age=60',
      'vibench_session=t\u0000x; Path=/; Max-Age=60',
      '',
    ]) {
      expect(readSetCookie(header, NOW), header).toBeUndefined();
    }
  });

  it('名字和属性名不分大小写的地方照 RFC 6265：属性名不分，cookie 名分', () => {
    expect(readSetCookie('vibench_session=t; path=/; max-age=60', NOW)).toMatchObject({ kind: 'session', value: 't' });
    expect(readSetCookie('Vibench_Session=t; Path=/; Max-Age=60', NOW)).toBeUndefined();
  });
});

describe('请求带哪些 cookie', () => {
  const session = { value: 'tok_1', expiresAt: NOW + 60_000 };
  const preauth = new Map([
    ['vibench_preauth_login', { value: 'pl', expiresAt: NOW + 60_000 }],
    ['vibench_preauth_register', { value: 'pr', expiresAt: NOW - 1 }],
  ]);

  it('登录 cookie 每个请求都带；预认证只带给 /api/auth/passkey 下面的路径；过期的不带', () => {
    expect(cookieHeader('/api/issues', session, preauth, NOW)).toBe('vibench_session=tok_1');
    expect(cookieHeader('/api/auth/passkey/login', session, preauth, NOW)).toBe(
      'vibench_session=tok_1; vibench_preauth_login=pl',
    );
    expect(cookieHeader('/api/auth/passkeyx', session, preauth, NOW)).toBe('vibench_session=tok_1');
    expect(cookieHeader('/api/issues', { value: 'old', expiresAt: NOW }, new Map(), NOW)).toBeUndefined();
    expect(cookieHeader('/api/issues', undefined, new Map(), NOW)).toBeUndefined();
  });
});
