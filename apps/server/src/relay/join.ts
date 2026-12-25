import { machineHeaders } from './machine.ts';
import WebSocket from 'ws-npm';
import { mobileAgent } from './mobile-agent.ts';
import {
  RELAY_JOIN_OUTCOMES,
  RELAY_PROTOCOL,
  RELAY_SUBPROTOCOL,
  RELAY_JSON_MAX_BYTES,
  parseRelayText,
  relayServerSchema,
  type RelayServer,
} from '@vibench/connection/relay';

export type Joined = Extract<RelayServer, { kind: 'joined' }>;
/**
 * One attempt only: once send is called, loss of the reply is an unknown outcome. Offers RELAY_JOIN_OUTCOMES so the
 * relay may refuse with the specific codes (full, waiting, renewable expiry, unchecked), none of which used the code.
 */
export function redeemInvite(url: string, invite: string, timeoutMs = 8000, machine?: string): Promise<Joined> {
  return new Promise((resolve, reject) => {
    let sent = false,
      settled = false;
    const ws = new WebSocket(url, [RELAY_SUBPROTOCOL, RELAY_JOIN_OUTCOMES], {
      headers: machineHeaders(machine),
      ...mobileAgent(url),
      perMessageDeflate: false,
      maxPayload: RELAY_JSON_MAX_BYTES,
      handshakeTimeout: timeoutMs,
      followRedirects: false,
    });
    const finish = (value?: Joined, code?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.terminate();
      if (value) resolve(value);
      else reject(new Error(code ?? (sent ? 'join_unknown' : 'relay_unreachable')));
    };
    const timer = setTimeout(() => finish(), timeoutMs);
    ws.on('open', () => {
      sent = true;
      ws.send(JSON.stringify({ kind: 'join', relayProtocol: RELAY_PROTOCOL, invite }));
    });
    ws.on('message', (data, binary) => {
      try {
        if (binary) return finish();
        const m = parseRelayText(data.toString(), relayServerSchema);
        if (m.kind === 'joined') finish(m);
        else if (m.kind === 'error') finish(undefined, m.code);
        else finish();
      } catch {
        finish();
      }
    });
    ws.on('error', () => finish());
    ws.on('close', () => finish());
  });
}
