// A real P-256 WebAuthn authenticator for the transport checks: none attestation, user verified,
// DER assertion signatures, a discoverable credential that answers with its user handle. Written here
// from the WebAuthn format, not imported from the Server.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

interface Options {
  challenge: string;
  origin: string;
  rpId: string;
  counter?: number;
}
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest();
const b64 = (value: Uint8Array) => Buffer.from(value).toString('base64url');

/** The small CBOR subset WebAuthn needs: unsigned/negative integers, byte and text strings, maps. */
function cbor(value: number | string | Uint8Array | Map<number | string, unknown>): Buffer {
  const head = (major: number, length: number) => {
    if (length < 24) return Buffer.from([(major << 5) | length]);
    if (length < 256) return Buffer.from([(major << 5) | 24, length]);
    const out = Buffer.alloc(3);
    out[0] = (major << 5) | 25;
    out.writeUInt16BE(length, 1);
    return out;
  };
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value]);
  const parts: Buffer[] = [head(5, value.size)];
  for (const [key, item] of value) parts.push(cbor(key), cbor(item as never));
  return Buffer.concat(parts);
}

export class SoftAuthenticator {
  readonly keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  readonly id = randomBytes(32).toString('base64url');
  /** The registration options' `user.id` (base64url), given back as `userHandle` when logging in. */
  userHandle?: string;

  private clientData(type: string, options: Options): Buffer {
    return Buffer.from(
      JSON.stringify({ type, challenge: options.challenge, origin: options.origin, crossOrigin: false }),
    );
  }

  /** UP, UV, backup eligible and backed up; AT on registration. */
  private authData(options: Options, registration: boolean): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(options.counter ?? 0);
    return Buffer.concat([hash(options.rpId), Buffer.from([1 | 4 | 8 | 16 | (registration ? 64 : 0)]), counter]);
  }

  register(options: Options & { userId: string }) {
    this.userHandle = options.userId;
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    const key = new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')],
    ]);
    const credential = Buffer.from(this.id, 'base64url');
    const length = Buffer.alloc(2);
    length.writeUInt16BE(credential.length);
    const authData = Buffer.concat([this.authData(options, true), Buffer.alloc(16), length, credential, cbor(key)]);
    const attestation = cbor(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', authData],
      ]),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64(this.clientData('webauthn.create', options)),
        attestationObject: b64(attestation),
        transports: ['internal'],
      },
    };
  }

  login(options: Options) {
    const data = this.clientData('webauthn.get', options);
    const authData = this.authData(options, false);
    const signature = sign('sha256', Buffer.concat([authData, hash(data)]), this.keys.privateKey);
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64(data),
        authenticatorData: b64(authData),
        signature: b64(signature),
        userHandle: this.userHandle,
      },
    };
  }
}
