// The host's pinned key travels and is stored as canonical unpadded base64url, as the host writes
// it (apps/server/src/relay/identity.ts): anything else is not that key.

const ALPHABET = /^[A-Za-z0-9_-]*$/;

export function base64urlBytes(text: string): Uint8Array | undefined {
  if (!ALPHABET.test(text) || text.length % 4 === 1) return undefined;
  const padded = text
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(text.length / 4) * 4, '=');
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return undefined;
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return bytesBase64url(bytes) === text ? bytes : undefined;
}

export function bytesBase64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
