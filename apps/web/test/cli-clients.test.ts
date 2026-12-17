import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api/client.ts';
import type { CliAuthorization } from '../src/lib/api/types.ts';
import {
  authorizationState,
  CLI_PERMISSIONS,
  cliPermissionLabel,
  DEFAULT_CLI_PERMISSION,
  normalizeUserCode,
} from '../src/lib/cli-clients.ts';

const pending: CliAuthorization = {
  name: 'claude 终端',
  userCode: 'ABCD-EFGH',
  requestedAt: '2026-11-18T12:00:00.000Z',
  status: 'pending',
};

describe('三档权限', () => {
  it('按术语表的顺序和显示名列出，默认只读', () => {
    expect(CLI_PERMISSIONS.map((one) => [one.value, one.label])).toEqual([
      ['read', '只读'],
      ['write', '读 + 创建'],
      ['start', '读 + 创建 + 启动'],
    ]);
    expect(DEFAULT_CLI_PERMISSION).toBe('read');
  });

  it('显示名按权限值取；不认识的值原样显示', () => {
    expect(cliPermissionLabel('write')).toBe('读 + 创建');
    expect(cliPermissionLabel('admin')).toBe('admin');
  });
});

describe('手动输入的验证码', () => {
  it('写成主机给的样子：大写、中间一个连字符', () => {
    expect(normalizeUserCode('ABCD-EFGH')).toBe('ABCD-EFGH');
    expect(normalizeUserCode('abcd-efgh')).toBe('ABCD-EFGH');
    expect(normalizeUserCode('abcdefgh')).toBe('ABCD-EFGH');
    expect(normalizeUserCode(' ab cd ef gh ')).toBe('ABCD-EFGH');
    expect(normalizeUserCode('AB2D–EF9H')).toBe('AB2D-EF9H');
  });

  it('不是 8 位字母和数字的不算验证码', () => {
    expect(normalizeUserCode('')).toBeUndefined();
    expect(normalizeUserCode('ABCD-EFG')).toBeUndefined();
    expect(normalizeUserCode('ABCD-EFGHI')).toBeUndefined();
    expect(normalizeUserCode('ABCD-EF?H')).toBeUndefined();
  });
});

describe('批准页显示什么', () => {
  it('没有验证码时让用户输入', () => {
    expect(authorizationState({ code: undefined })).toEqual({ kind: 'enter' });
  });

  it('地址里的验证码不像验证码，也让用户重新输入，不去问主机', () => {
    expect(authorizationState({ code: 'nope' })).toEqual({ kind: 'enter', invalid: 'nope' });
  });

  it('读的途中是 loading', () => {
    expect(authorizationState({ code: 'ABCD-EFGH' })).toEqual({ kind: 'loading' });
  });

  it('按主机给的状态：待批准、已批准、已拒绝', () => {
    expect(authorizationState({ code: 'ABCD-EFGH', data: pending })).toEqual({
      kind: 'pending',
      authorization: pending,
    });
    const approved = { ...pending, status: 'approved' as const };
    expect(authorizationState({ code: 'ABCD-EFGH', data: approved })).toEqual({
      kind: 'approved',
      authorization: approved,
    });
    const denied = { ...pending, status: 'denied' as const };
    expect(authorizationState({ code: 'ABCD-EFGH', data: denied })).toEqual({ kind: 'denied', authorization: denied });
  });

  it('410 authorization_expired 是过期（或验证码不对），不是故障', () => {
    const expired = new ApiError(410, 'authorization_expired', '验证码已失效，请重新申请');
    expect(authorizationState({ code: 'ABCD-EFGH', error: expired })).toEqual({ kind: 'expired' });
  });

  it('批准或拒绝时主机说已经过期，也显示过期，盖过读到的待批准', () => {
    const expired = new ApiError(410, 'authorization_expired', '验证码已失效，请重新申请');
    expect(authorizationState({ code: 'ABCD-EFGH', data: pending, decisionError: expired })).toEqual({
      kind: 'expired',
    });
  });

  it('其余错误是故障，原样交给页面显示', () => {
    const down = new ApiError(0, 'network_error', '连不上 Server');
    expect(authorizationState({ code: 'ABCD-EFGH', error: down })).toEqual({ kind: 'fault', error: down });
  });
});
