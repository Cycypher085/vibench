// The WebAuthn user handle of a passkey made by a host, shared by the Server (registration options,
// login checks) and the hosted page (deciding whether a refused passkey belongs to the host it paired
// with). Web Crypto only, so it runs the same in Node and in the browser.

const DOMAIN = 'vibench-passkey-user-v1\0';

/**
 * SHA-256 over a domain tag and the UTF-8 host ID and user ID, each after its byte length as a
 * big-endian uint32, so no two pairs share an encoding; 32 bytes as canonical unpadded base64url,
 * which is how WebAuthn JSON carries `user.id` and `response.userHandle`. The same user on another
 * host, or on the same Mac after it joined the relay again (a new host ID), gets another handle.
 */
export async function passkeyUserHandle(hostId: string, userId: string): Promise<string> {
  const encoder = new TextEncoder();
  const parts = [encoder.encode(DOMAIN)];
  for (const value of [hostId, userId]) {
    const bytes = encoder.encode(value);
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, bytes.length);
    parts.push(length, bytes);
  }
  const data = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
