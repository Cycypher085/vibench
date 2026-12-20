import type { HostRelayStatus, Passkey } from '@vibench/http';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api/client.ts';
import { lastUsable, linkMaker, pairingReasonOf, pairingUnavailableText } from '../src/lib/pairing/host-status.ts';

// 连接新设备 on the account page (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md PRD 验证 6, 总 plan 功能 2、13):
// whether a pairing link can be made is the host's word (GET /api/relay/status, the same rule as
// making one), each reason said apart; a host only out of touch with the relay for now can still
// make one; and a status that could not be read is never taken for a revoked membership.

const STATUS: HostRelayStatus = {
  host: { id: `rh_${'a'.repeat(43)}`, name: 'Atlas' },
  direct: null,
  membership: 'joined',
  enabled: true,
  connection: 'connected',
  pairing: { available: true, reason: null },
};

describe('能不能生成配对链接', () => {
  it('加入了、开着、连着：可以，没有附注', () => {
    expect(linkMaker(STATUS)).toEqual({ kind: 'available' });
  });

  it('加入了但此刻没连上中转：仍可生成，说主机连上之后才能用', () => {
    for (const connection of ['connecting', 'error', 'stopped'] as const)
      expect(linkMaker({ ...STATUS, connection })).toEqual({
        kind: 'available',
        note: '这台 Mac 已加入中转，正在等待重连，无需再填准入码。连上后才能用配对链接。',
      });
  });

  it('不能生成：五种原因各说各的，未加入和撤销照 PRD 的原话', () => {
    const cases = [
      ['relay_unjoined', '这台主机还没有加入中转，需要准入码'],
      ['relay_revoked', '这台主机的中转资格已被撤销'],
      ['relay_disabled', '这台主机的中转连接已关闭，重新打开后才能连接新设备'],
      ['web_origin_missing', '主机没有设置托管网页的地址（VIBENCH_WEB_ORIGIN），新设备无从打开配对链接'],
      ['host_identity_unavailable', '读不出这台主机的中转身份，暂时不能生成配对链接'],
    ] as const;
    for (const [reason, text] of cases) {
      expect(pairingUnavailableText(reason)).toBe(text);
      expect(linkMaker({ ...STATUS, pairing: { available: false, reason } })).toEqual({
        kind: 'unavailable',
        reason,
        text,
      });
    }
  });

  it('读不到状态（网络断了等）：不知道，不说资格被撤销，按钮照样能试', () => {
    expect(linkMaker(undefined)).toEqual({ kind: 'unknown' });
  });

  it('生成时主机拒绝：从错误码读出同一种原因；别的错误不是', () => {
    expect(pairingReasonOf(new ApiError(409, 'relay_revoked', 'x'))).toBe('relay_revoked');
    expect(pairingReasonOf(new ApiError(503, 'host_identity_unavailable', 'x'))).toBe('host_identity_unavailable');
    expect(pairingReasonOf(new ApiError(0, 'network_error', '连不上 Server'))).toBeUndefined();
    expect(pairingReasonOf(new Error('relay_revoked'))).toBeUndefined();
  });
});

describe('删除时的提醒', () => {
  const key = (id: string, usable: boolean): Passkey => ({
    id,
    name: id,
    createdAt: '2026-11-01T00:00:00Z',
    lastUsedAt: null,
    usable,
  });

  it('最后一把能用的：按 usable 数，不能用的不算', () => {
    expect(lastUsable([key('a', true), key('b', false)], 'a')).toBe(true);
    expect(lastUsable([key('a', true), key('b', true)], 'a')).toBe(false);
  });

  it('删一把本来就不能用的：不算最后一把', () => {
    expect(lastUsable([key('a', false)], 'a')).toBe(false);
    expect(lastUsable([key('a', true), key('b', false)], 'b')).toBe(false);
  });
});
