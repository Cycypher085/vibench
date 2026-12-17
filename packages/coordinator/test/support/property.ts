import fc from 'fast-check';

// Property tests run on the same generated inputs every time (a fixed seed), so a failure is a
// failure of the code and not of the draw. To explore, when changing a module they cover:
//
//     VIBENCH_PROPERTY_RUNS=5000 pnpm test test/<file>.property.test.ts
//
// draws that many inputs per property from a fresh seed. A counterexample it prints becomes an
// example in the module's ordinary test, and the generator is widened until the fixed run finds it.
const explore = Number(process.env.VIBENCH_PROPERTY_RUNS);
fc.configureGlobal(explore > 0 ? { numRuns: explore } : { seed: 20261118, numRuns: 200 });

/** Runs of a property whose every run is a whole world (slower): n, unless exploring. */
export const runs = (n: number) => (explore > 0 ? explore : n);

export { fc };
