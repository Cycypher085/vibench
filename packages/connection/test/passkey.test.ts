import { createHash } from 'node:crypto';
import { describe, expect, it } from '@vibench/test-kit';
import { passkeyUserHandle } from '../src/passkey.ts';

const HOST_ID = 'rh_' + 'h'.repeat(43);

/** The definition, spelled out with Node's own SHA-256. */
function expected(hostId: string, userId: string): string {
  const prefixed = (value: string) => {
    const bytes = Buffer.from(value, 'utf8');
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  return createHash('sha256')
    .update(Buffer.concat([Buffer.from('vibench-passkey-user-v1\0', 'utf8'), prefixed(hostId), prefixed(userId)]))
    .digest()
    .toString('base64url');
}

describe('通行密钥的 user handle', () => {
  it('SHA-256 of a domain tag and the length-prefixed UTF-8 host ID and user ID, as canonical base64url', async () => {
    const handle = await passkeyUserHandle(HOST_ID, 'usr_1');
    expect(handle).toBe(expected(HOST_ID, 'usr_1'));
    expect(Buffer.from(handle, 'base64url')).toHaveLength(32);
    expect(handle).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await passkeyUserHandle('中', 'x')).toBe(expected('中', 'x'));
  });

  it('pinned value: Web and Server must agree on it byte for byte', async () => {
    expect(await passkeyUserHandle('rh_example', 'usr_example')).toBe('uMuMg5-FMkiJtMBQVD9jGig97nEqg6RY9RrFJfBBb3U');
  });

  it('another host or another user gives another handle; concatenation is not ambiguous', async () => {
    expect(await passkeyUserHandle(HOST_ID, 'usr_1')).not.toBe(
      await passkeyUserHandle('rh_' + 'o'.repeat(43), 'usr_1'),
    );
    expect(await passkeyUserHandle(HOST_ID, 'usr_1')).not.toBe(await passkeyUserHandle(HOST_ID, 'usr_2'));
    expect(await passkeyUserHandle('ab', 'c')).not.toBe(await passkeyUserHandle('a', 'bc'));
  });
});
