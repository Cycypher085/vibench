import type { HostRelayStatus, Passkey, PairingUnavailableReason } from '@vibench/http';
import { ApiError } from '../api/client.ts';

// 连接新设备 on the account page (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md PRD 验证 6, 总 plan 功能 2、
// 13): whether a pairing link can be made is what the host says (GET /api/relay/status, the rule the
// making itself follows), never worked out here. A host only out of touch with the relay for now
// can still make one. A status that could not be read says nothing: never taken for revoked.

export type LinkMaker =
  | { kind: 'available'; note?: string }
  | { kind: 'unavailable'; reason: PairingUnavailableReason; text: string }
  /** The status could not be read: the button is still there to try. */
  | { kind: 'unknown' };

const REASONS: Record<PairingUnavailableReason, string> = {
  relay_unjoined: '这台主机还没有加入中转，需要准入码',
  relay_revoked: '这台主机的中转资格已被撤销',
  relay_disabled: '这台主机的中转连接已关闭，重新打开后才能连接新设备',
  web_origin_missing: '主机没有设置托管网页的地址（VIBENCH_WEB_ORIGIN），新设备无从打开配对链接',
  host_identity_unavailable: '读不出这台主机的中转身份，暂时不能生成配对链接',
};

export function linkMaker(status: HostRelayStatus | undefined): LinkMaker {
  if (!status) return { kind: 'unknown' };
  const { reason } = status.pairing;
  if (!status.pairing.available && reason) return { kind: 'unavailable', reason, text: REASONS[reason] };
  if (status.connection !== 'connected')
    return { kind: 'available', note: '这台 Mac 已加入中转，正在等待重连，无需再填准入码。连上后才能用配对链接。' };
  return { kind: 'available' };
}

export function pairingUnavailableText(reason: PairingUnavailableReason): string {
  return REASONS[reason];
}

/** Why the host refused to make a link, when its error is one of the reasons. */
export function pairingReasonOf(error: unknown): PairingUnavailableReason | undefined {
  return error instanceof ApiError && Object.hasOwn(REASONS, error.code)
    ? (error.code as PairingUnavailableReason)
    : undefined;
}

/** Deleting this one leaves no passkey that can log in now (one for another host identity cannot). */
export function lastUsable(passkeys: Passkey[], id: string): boolean {
  const usable = passkeys.filter((passkey) => passkey.usable);
  return usable.length === 1 && usable[0]!.id === id;
}
