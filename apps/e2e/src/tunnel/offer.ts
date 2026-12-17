// The pairing link `POST /api/passkey-links` and `relay pair-link` make: `<VIBENCH_WEB_ORIGIN>/#offer=<b64>`,
// <b64> the unpadded base64url of a JSON with exactly these keys in this order. Written from
// kb/docs/server-api.md「配对链接」, not imported from the Server, so a change there fails here.

export interface Offer {
  format: 1;
  relayUrl: string;
  hostId: string;
  /** The host's Noise static public key, canonical base64url. */
  hostPublicKey: string;
  /** 32 random bytes, canonical base64url (43 characters). */
  token: string;
}

const KEYS = ['format', 'relayUrl', 'hostId', 'hostPublicKey', 'token'];

/** The offer of a pairing link made for `origin`; throws when the link is not exactly that form. */
export function parseOffer(link: string, origin: string): Offer {
  const url = new URL(link);
  const encoded = url.hash.startsWith('#offer=') ? url.hash.slice('#offer='.length) : '';
  if (url.origin !== origin || url.pathname !== '/' || url.search || !encoded)
    throw new Error(`not a pairing link of ${origin}: ${link}`);
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.toString('base64url') !== encoded) throw new Error(`not canonical base64url: ${encoded}`);
  const offer = JSON.parse(bytes.toString('utf8')) as Offer;
  if (Object.keys(offer).join() !== KEYS.join()) throw new Error(`unexpected offer keys: ${Object.keys(offer).join()}`);
  return offer;
}
