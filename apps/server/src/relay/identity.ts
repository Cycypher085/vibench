import { createPrivateKey, createPublicKey, randomBytes, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { writeAtomic } from './state.ts';

export interface NoiseIdentity {
  privateKey: Uint8Array;
  publicKey: string;
}

const KEY_FILE = 'noise-key.json';
/** Written after the first key: from then on a missing key file is an error, never a reason to make a new one. */
const MARKER = 'noise-identity-established';
const key = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const schema = z.strictObject({ schema: z.literal(1), privateKey: key, publicKey: key });

/** X25519 public key derived by Node's own crypto, independently of the Noise implementation. */
function publicOf(privateKey: Uint8Array): Buffer {
  const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), privateKey]);
  const object = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  pkcs8.fill(0);
  return createPublicKey(object).export({ format: 'der', type: 'spki' }).subarray(-32);
}

/**
 * The host's static Noise key, separate from registration.json. Called only while HostRelay owns
 * the state directory (0700). Generated once; a damaged, loosened or missing established key is an
 * error and is never replaced, because devices pin the public key. `create: false` (the offline
 * command line) only reads one that is there.
 */
export function loadNoiseIdentity(dir: string, options: { create?: boolean } = {}): NoiseIdentity {
  const file = join(dir, KEY_FILE);
  const entries = readdirSync(dir);
  if (!entries.includes(KEY_FILE)) {
    if (entries.includes(MARKER) || options.create === false) throw Error('missing_noise_identity');
    const privateKey = randomBytes(32);
    writeAtomic(dir, KEY_FILE, {
      schema: 1,
      privateKey: privateKey.toString('base64url'),
      publicKey: publicOf(privateKey).toString('base64url'),
    });
    privateKey.fill(0);
  }
  const stat = lstatSync(file);
  if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.size > 1024) throw Error('invalid_noise_identity');
  const parsed = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) throw Error('invalid_noise_identity');
  const secret = Buffer.from(parsed.data.privateKey, 'base64url');
  const pub = Buffer.from(parsed.data.publicKey, 'base64url');
  if (
    secret.length !== 32 ||
    pub.length !== 32 ||
    secret.toString('base64url') !== parsed.data.privateKey ||
    pub.toString('base64url') !== parsed.data.publicKey ||
    !timingSafeEqual(publicOf(secret), pub)
  ) {
    secret.fill(0);
    throw Error('invalid_noise_identity');
  }
  if (!entries.includes(MARKER) && options.create !== false) writeAtomic(dir, MARKER, { schema: 1 });
  return { privateKey: secret, publicKey: parsed.data.publicKey };
}
