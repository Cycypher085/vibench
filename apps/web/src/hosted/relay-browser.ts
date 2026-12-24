import { RELAY_SUBPROTOCOL } from '@vibench/connection/relay';
import type { SocketLike } from '@/lib/tunnel/channel.ts';
import { WEB_BUILD } from '@/lib/web-build.ts';

// Only change transport for the pinned relay. A direct host or another saved pairing
// must never be forwarded. Reconnect policy and Noise authentication stay in the tunnel.
let preferPage = true;
export function browserSocket(url: string, protocol: string): SocketLike {
  const gateway = WEB_BUILD.relayGateway;
  if (!gateway || url !== WEB_BUILD.relayUrl || protocol !== RELAY_SUBPROTOCOL || location.origin !== WEB_BUILD.origin)
    return new WebSocket(url, protocol) as unknown as SocketLike;
  const page = preferPage;
  const socket = new WebSocket(page ? gateway : url, protocol);
  let opened = false;
  socket.addEventListener('open', () => {
    opened = true;
  });
  socket.addEventListener('close', () => {
    // Only an unsuccessful upgrade changes the next attempt. Never replay a message.
    if (!opened) preferPage = !page;
  });
  return socket as unknown as SocketLike;
}
