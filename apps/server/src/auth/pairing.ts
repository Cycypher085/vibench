import type { HostRelayStatus, PairingOffer, PairingUnavailableReason } from '@vibench/http';
import type { Config } from '../config.ts';
import { AppError } from '../errors.ts';
import type { HostPairingState } from '../relay/host.ts';
import { rpOf } from './ingress.ts';

/** A Server without a relay state directory (only in-memory tests) has never joined. */
export const UNJOINED_HOST: HostPairingState = {
  direct: null,
  hostId: null,
  relayUrl: null,
  membership: 'unjoined',
  enabled: false,
  connection: 'stopped',
  publicKey: null,
  stateError: null,
};

/** The host a link can be made for: joined, switched on, with a web origin and a usable identity. */
export interface PairingHostIdentity {
  hostId: string;
  relayUrl: string;
  publicKey: string;
  rpId: string;
  origin: string;
}

/**
 * Why no pairing link can be made, from what the host has stored, never from how its connection
 * is doing right now: a relay out of reach for a while is not a reason. The account page, the
 * command line and every link check use this one rule.
 */
function unavailableReason(host: HostPairingState, config: Config): PairingUnavailableReason | null {
  // A registration that could not be read is not proof of never having joined.
  if (host.membership === 'unjoined') return host.stateError ? 'host_identity_unavailable' : 'relay_unjoined';
  if (host.membership === 'revoked') return 'relay_revoked';
  if (!host.enabled) return 'relay_disabled';
  if (!config.webOrigin) return 'web_origin_missing';
  if (!host.publicKey || !host.hostId || !host.relayUrl) return 'host_identity_unavailable';
  return null;
}

/** The identity links are made for and checked against; throws the reason when there is none. */
export function pairingIdentity(host: HostPairingState, config: Config): PairingHostIdentity {
  const reason = unavailableReason(host, config);
  const rp = rpOf(config);
  if (reason || !rp) throw pairingUnavailable(reason ?? 'web_origin_missing');
  return { hostId: host.hostId!, relayUrl: host.relayUrl!, publicKey: host.publicKey!, ...rp };
}

const MESSAGES: Record<PairingUnavailableReason, [409 | 503, string]> = {
  relay_unjoined: [409, '这台 Mac 还没有加入中转，先用邀请码加入'],
  relay_revoked: [409, '这台 Mac 的中转资格已被撤销，要重新加入中转'],
  relay_disabled: [409, '中转已关闭，打开之后才能配对'],
  web_origin_missing: [503, '还没有设置托管网页的地址'],
  host_identity_unavailable: [503, '主机的身份文件不可用，查看 Server 的中转状态'],
};

function pairingUnavailable(reason: PairingUnavailableReason): AppError {
  const [status, message] = MESSAGES[reason];
  return new AppError(status, reason, message);
}

/** GET /api/relay/status: no credential, key or token. */
export function relayStatusView(host: HostPairingState, config: Config): HostRelayStatus {
  const reason = unavailableReason(host, config);
  return {
    host: { id: host.hostId, name: config.hostName },
    direct: host.direct,
    membership: host.membership,
    enabled: host.enabled,
    connection: host.connection,
    pairing: { available: reason === null, reason },
  };
}

/** `<origin>/#offer=<canonical base64url of the UTF-8 JSON>`, keys in this order and no others. */
export function pairingUrl(identity: PairingHostIdentity, token: string): string {
  const offer: PairingOffer = {
    format: 1,
    relayUrl: identity.relayUrl,
    hostId: identity.hostId,
    hostPublicKey: identity.publicKey,
    token,
  };
  return `${identity.origin}/#offer=${Buffer.from(JSON.stringify(offer), 'utf8').toString('base64url')}`;
}
