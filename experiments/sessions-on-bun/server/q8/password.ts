// Q8: the server's argon2id hashes (apps/server/src/auth/password.ts, node:crypto argon2, default parameters):
// does a hash made in one runtime verify in the other?
// Run: node q8/password.ts hash <pw> ; bun q8/password.ts verify <pw> <hash>   (q8/password.sh does both directions)
import { DEFAULT_HASH_PARAMS, hashPassword, verifyPassword } from '../../../../apps/server/src/auth/password.ts';

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const [command, password, hash] = process.argv.slice(2);
const t0 = performance.now();
if (command === 'hash') {
  const made = await hashPassword(password!);
  console.log(
    JSON.stringify({
      runtime,
      command,
      params: DEFAULT_HASH_PARAMS,
      hash: made,
      ms: Math.round(performance.now() - t0),
    }),
  );
} else if (command === 'verify') {
  const ok = await verifyPassword(password!, hash!);
  const wrong = await verifyPassword(`${password}!`, hash!);
  console.log(
    JSON.stringify({ runtime, command, ok, wrongPasswordRejected: !wrong, ms: Math.round(performance.now() - t0) }),
  );
} else throw new Error('usage: password.ts hash <pw> | verify <pw> <hash>');
