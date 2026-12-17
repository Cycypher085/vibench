// Derived from Paseo c4b4516890cc8d5c78911a314cfb2c1257a26db8; Apache-2.0.
// Copyright (c) 2025-present Mohamed Boudra. Modified: fail-closed lifecycle, lengths, ownership.
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";

/** Noise spec §5.1 CipherState for ChaChaPoly. Nonce is 4 zero bytes then 64-bit little-endian n. */

export const NOISE_TAG_BYTES = 16;
export const NOISE_MAX_MESSAGE_BYTES = 65535;
const MAX_NONCE = (1n << 64n) - 1n;

export class NoiseProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoiseProtocolError";
  }
}

export class CipherState {
  private k: Uint8Array | null = null;
  private n = 0n;
  private closed = false;

  initializeKey(key: Uint8Array | null, nonce = 0n): void {
    if (this.closed) throw new NoiseProtocolError("CLOSED");
    this.k?.fill(0);
    this.k = key ? Uint8Array.from(key) : null;
    this.n = nonce;
  }

  hasKey(): boolean {
    return this.k !== null;
  }

  nonce(): bigint {
    return this.n;
  }

  encryptWithAd(ad: Uint8Array, plaintext: Uint8Array): Uint8Array {
    if (this.closed) throw new NoiseProtocolError("CLOSED");
    if (plaintext.length > 65519) throw new NoiseProtocolError("INVALID_LENGTH");
    if (this.k === null) return plaintext;
    const nonce = this.takeNonce();
    return chacha20poly1305(this.k, nonce, ad).encrypt(plaintext);
  }

  decryptWithAd(ad: Uint8Array, ciphertext: Uint8Array): Uint8Array {
    if (this.closed) throw new NoiseProtocolError("CLOSED");
    if (ciphertext.length > 65535 || (this.k && ciphertext.length < 16)) throw new NoiseProtocolError("INVALID_LENGTH");
    if (this.k === null) return ciphertext;
    if (this.n < 0n || this.n >= MAX_NONCE) throw new NoiseProtocolError("NONCE_EXHAUSTED");
    const plaintext = chacha20poly1305(this.k, encodeNonce(this.n), ad).decrypt(ciphertext);
    // Only a successful authentication advances the receive counter.
    this.n += 1n;
    return plaintext;
  }

  /** Reserves the next nonce synchronously so concurrent senders never share one. */
  private takeNonce(): Uint8Array {
    if (this.n < 0n || this.n >= MAX_NONCE) throw new NoiseProtocolError("NONCE_EXHAUSTED");
    const nonce = encodeNonce(this.n);
    this.n += 1n;
    return nonce;
  }

  clear(): void {
    this.closed = true;
    this.k?.fill(0);
    this.k = null;
    this.n = MAX_NONCE;
  }
}

function encodeNonce(n: bigint): Uint8Array {
  const nonce = new Uint8Array(12);
  let value = n;
  for (let i = 4; i < 12; i += 1) {
    nonce[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return nonce;
}
