import { afterAll, describe, it } from '@vibench/test-kit';
import { removeCopies } from './support/proxy.ts';
import { group2, seedsOf } from './support/proxy-faults.ts';

// The proxy under faults, group 2 (sessions-on-device.md step 8): group 1's faults anywhere, and the server's
// database or the device's store gone back to an earlier commit, and a command answered whose replica frames are
// lost before the store goes back. The script and the checks are in support/proxy-faults.ts.

afterAll(removeCopies);

describe('faults, group 2: and databases going back', () => {
  for (const seed of seedsOf(1_000, 10)) it(`seed ${seed}`, () => group2(seed));
});
