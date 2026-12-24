/**
 * An id made in this page: random, 32 hex digits. Not crypto.randomUUID, which a page that is not a
 * secure context (http:// on a LAN address) does not have.
 */
export function localId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
