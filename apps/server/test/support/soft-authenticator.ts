import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { cose, isoCBOR } from '@simplewebauthn/server/helpers';

interface Options {
  challenge: string; origin?: string; rpId?: string; uv?: boolean; counter?: number;
  /** Registration options carry the user handle; the authenticator keeps it like a resident key does. */
  user?: { id: string };
  /** For a login: another handle, or null for none at all. Default: the one kept at registration. */
  userHandle?: string | null;
}
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest();
const b64 = (value: Uint8Array) => Buffer.from(value).toString('base64url');

/** A real P-256 authenticator: none attestation, synced flags, DER assertion signatures. */
export class SoftAuthenticator {
  readonly keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  readonly id = randomBytes(32).toString('base64url');
  userHandle: string | undefined;

  private clientData(type: string, options: Options): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge: options.challenge, origin: options.origin ?? 'https://i.vibench.dev', crossOrigin: false }));
  }

  private authData(options: Options, registration: boolean): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(options.counter ?? 0);
    const flags = 1 | (options.uv === false ? 0 : 4) | 8 | 16 | (registration ? 64 : 0);
    return Buffer.concat([hash(options.rpId ?? 'i.vibench.dev'), Buffer.from([flags]), counter]);
  }

  register(options: Options) {
    this.userHandle = options.user?.id ?? this.userHandle;
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    const key = new Map<number, number | Uint8Array>([
      [cose.COSEKEYS.kty, cose.COSEKTY.EC2], [cose.COSEKEYS.alg, cose.COSEALG.ES256],
      [cose.COSEKEYS.crv, cose.COSECRV.P256],
      [cose.COSEKEYS.x, Buffer.from(jwk.x!, 'base64url')], [cose.COSEKEYS.y, Buffer.from(jwk.y!, 'base64url')],
    ]);
    const credential = Buffer.from(this.id, 'base64url');
    const length = Buffer.alloc(2); length.writeUInt16BE(credential.length);
    const authData = Buffer.concat([this.authData(options, true), Buffer.alloc(16), length, credential, isoCBOR.encode(key)]);
    const attestation = isoCBOR.encode(new Map<string, string | Map<string, never> | Uint8Array>([['fmt', 'none'], ['attStmt', new Map<string, never>()], ['authData', authData]]));
    return { id: this.id, rawId: this.id, type: 'public-key', clientExtensionResults: {}, response: {
      clientDataJSON: b64(this.clientData('webauthn.create', options)), attestationObject: b64(attestation), transports: ['internal'],
    } };
  }

  login(options: Options) {
    const data = this.clientData('webauthn.get', options);
    const authData = this.authData(options, false);
    const signature = sign('sha256', Buffer.concat([authData, hash(data)]), this.keys.privateKey);
    if (signature[0] !== 0x30) throw new Error('expected DER ECDSA sequence');
    const userHandle = options.userHandle === undefined ? this.userHandle : options.userHandle;
    return { id: this.id, rawId: this.id, type: 'public-key', clientExtensionResults: {}, response: {
      clientDataJSON: b64(data), authenticatorData: b64(authData), signature: b64(signature),
      ...(userHandle ? { userHandle } : {}),
    } };
  }
}
