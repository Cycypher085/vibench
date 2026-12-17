import type { PairingOffer } from '@vibench/http';
import { browserWebAuthn } from '@/app/webauthn.ts';
import { PAGE_DISCOVERY } from '@/lib/connection/versions.ts';
import { type PairingControl, PairingFlow } from '@/lib/pairing/flow.ts';
import type { SocketLike } from '@/lib/tunnel/channel.ts';
import { PairingStore } from '@/lib/tunnel/store.ts';
import { createTabSync } from '@/lib/tunnel/tabs.ts';

// The pairing with the browser's own parts (lib/pairing/flow.ts): IndexedDB, WebSocket, the system's
// passkey sheet and the tabs' channel. The hosted shell loads this module only once a link is to be
// used, so an unpaired page asks nothing of anyone until then.

export function browserPairing(offer: PairingOffer): PairingControl {
  const flow = new PairingFlow({
    offer,
    store: new PairingStore(indexedDB),
    versions: PAGE_DISCOVERY,
    // The browser's WebSocket, as the narrower shape the tunnel uses.
    createSocket: (url, protocol) => new WebSocket(url, protocol) as unknown as SocketLike,
    webauthn: browserWebAuthn,
    tabs: createTabSync(),
  });
  void flow.start();
  return flow;
}
