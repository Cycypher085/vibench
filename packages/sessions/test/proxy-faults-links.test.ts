import { beforeAll, describe, it } from '@vibench/test-kit';
import { calmOutcome, group1, seedsOf } from './support/proxy-faults.ts';

// The proxy under faults, group 1 (sessions-on-device.md step 8): the link drops, an answer or the acknowledgements
// are lost, the server restarts, anywhere; the device restarts and the user stops at moments the run without faults has too. The end
// is the same as without the faults. The script and the checks are in support/proxy-faults.ts.

describe('faults, group 1: the link, lost answers, restarts', () => {
  for (const seed of seedsOf(1_000, 7))
    describe(`seed ${seed}`, () => {
      // A seed is two runs of the script: the one without faults here, so that neither has the other's time on it.
      let calm: Awaited<ReturnType<typeof calmOutcome>>;
      beforeAll(async () => {
        calm = await calmOutcome(seed);
      });
      it('ends the same as without the faults', () => group1(seed, calm));
    });
});
