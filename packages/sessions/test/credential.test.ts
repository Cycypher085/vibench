import { createHash, createHmac } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from '@vibench/test-kit';
import { base64url, cliCredentialOf, credentialOf, hmacSha256, sha256, verifyCredential } from '../src/credential.ts';

// The MCP credential (K21): <session id>.<base64url(HMAC-SHA256(secret, "vibench-mcp:" + session id))>.
// The package computes it without node: modules; node:crypto is the reference here.

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const bytes = (text: string) => new TextEncoder().encode(text);

describe('HMAC-SHA256', () => {
  it('RFC 4231 test cases 1, 2 and 6 (a key longer than a block)', () => {
    expect(hex(hmacSha256(new Uint8Array(20).fill(0x0b), bytes('Hi There')))).toBe(
      'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
    );
    expect(hex(hmacSha256(bytes('Jefe'), bytes('what do ya want for nothing?')))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    expect(
      hex(hmacSha256(new Uint8Array(131).fill(0xaa), bytes('Test Using Larger Than Block-Size Key - Hash Key First'))),
    ).toBe('60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54');
  });

  it('agrees with node:crypto for any key and message (fixed seed)', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), fc.uint8Array({ maxLength: 300 }), (key, message) => {
        expect(hex(sha256(message))).toBe(createHash('sha256').update(message).digest('hex'));
        expect(hex(hmacSha256(key, message))).toBe(createHmac('sha256', key).update(message).digest('hex'));
        expect(base64url(message)).toBe(Buffer.from(message).toString('base64url'));
      }),
      { seed: 20261201, numRuns: 300 },
    );
  });
});

// The command line's credential (review rl-p6-rev3 B1): the Server's agent-access.ts cliCredential, which
// apps/server/test/cli-credential-parity.test.ts compares byte for byte.
describe("the command line's credential", () => {
  it('is base64url(HMAC-SHA256(secret, "vibench-cli:" + session id)), as node:crypto has it, for any secret and id', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), fc.string({ minLength: 1, maxLength: 40 }), (secret, id) => {
        expect(cliCredentialOf(secret, id)).toBe(createHmac('sha256', secret).update(`vibench-cli:${id}`).digest('base64url'));
      }),
      { seed: 6_003, numRuns: 200 },
    );
  });
});

describe('the credential', () => {
  it('is the session id and the HMAC of it, as node:crypto has it', () => {
    const expected = createHmac('sha256', 'secret').update('vibench-mcp:as_1').digest('base64url');
    expect(credentialOf('secret', 'as_1')).toBe(`as_1.${expected}`);
  });

  it('verifies to its session; another secret, another session or a changed character does not', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), fc.stringMatching(/^as_[0-9A-Z]{1,26}$/), (secret, sessionId) => {
        const credential = credentialOf(secret, sessionId);
        expect(verifyCredential(secret, credential)).toBe(sessionId);
        expect(verifyCredential(`${secret}x`, credential)).toBeUndefined();
        expect(verifyCredential(secret, credential.replace(sessionId, `${sessionId}0`))).toBeUndefined();
        const last = credential.at(-1) === 'A' ? 'B' : 'A';
        expect(verifyCredential(secret, credential.slice(0, -1) + last)).toBeUndefined();
      }),
      { seed: 20261201, numRuns: 200 },
    );
    expect(verifyCredential('secret', 'no-dot')).toBeUndefined();
    expect(verifyCredential('secret', '.abc')).toBeUndefined();
  });
});
