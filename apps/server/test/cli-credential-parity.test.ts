import { describe, expect, it } from '@vibench/test-kit';
import { cliCredentialOf } from '@vibench/sessions';
import { cliCredential, verifyCredential } from '../src/domain/agent-access.ts';

// Review rl-p6-rev3 B1: the proxy sends the command line's credential with sessions.open (cliCredentialOf, pure
// TypeScript in the sessions package); the Server's /agent/v1 checks it with agent-access.ts. Byte for byte the same.

/** Secrets and ids of every length around the HMAC block, with characters of one, two, three and four UTF-8 bytes. */
function cases(): [string, string][] {
  const chars = ['a', 'Z', '0', '-', '_', 'é', '中', '😀', ' '];
  let seed = 6_004;
  const next = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed;
  };
  const text = (length: number) => Array.from({ length }, () => chars[next() % chars.length]).join('');
  const out: [string, string][] = [['', 'ses_1']];
  for (const length of [1, 31, 32, 63, 64, 65, 100, 200]) out.push([text(length), `ses_${text(1 + (next() % 30))}`]);
  return out;
}

describe("the command line's credential: the proxy's and the Server's", () => {
  it('are the same for every secret and session id, and the Server verifies the proxy’s', () => {
    for (const [secret, id] of cases()) {
      expect([secret, id, cliCredentialOf(secret, id)]).toEqual([secret, id, cliCredential(secret, id)]);
      expect(verifyCredential(secret, id, cliCredentialOf(secret, id))).toBe(true);
    }
  });
});
