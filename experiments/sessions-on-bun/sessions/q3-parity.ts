// Q3: the same 11 recordings through the gateway stand-in and through the local runner; the events the
// owner takes, the items, the inputs' state and the commands must be the same. Both SQLite bindings, so
// the run doubles as Q1's wider check (and node:sqlite vs bun:sqlite are compared too).
// Run: bun q3-parity.ts [fixture ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FixtureName } from '../../../packages/sessions/test/support/fixtures.ts';
import { diff, FIXTURES, playSide, type Outcome } from './lib/parity.ts';
import { EVIDENCE, runtime } from './lib/paths.ts';

const only = process.argv.slice(2) as FixtureName[];
const fixtures = only.length ? only : FIXTURES;
const dir = join(EVIDENCE, 'q3');
mkdirSync(join(dir, 'outcomes'), { recursive: true });

const compared = (outcome: Outcome) => ({
  taken: outcome.taken,
  items: outcome.items,
  inputs: outcome.inputs,
  interrupts: outcome.interrupts,
  commands: outcome.commands,
  state: outcome.state,
  errors: outcome.errors,
  declined: outcome.declined,
});

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
type Diff = { path: string; a: unknown; b: unknown };
/** Splits diffs into those where both values are timestamps (the event's ts: wall clock in EventLog, a fake clock in FakeDevice) and the rest. */
const split = (diffs: Diff[]) => {
  const stamp = (d: Diff) => typeof d.a === 'string' && typeof d.b === 'string' && ISO.test(d.a) && ISO.test(d.b);
  return {
    real: diffs.filter((d) => !stamp(d)),
    timestampPaths: [...new Set(diffs.filter(stamp).map((d) => d.path.replace(/\/\d+\//g, '/*/')))],
  };
};

const summary: Record<string, unknown>[] = [];
for (const fixture of fixtures) {
  const runs: Record<string, Outcome> = {};
  for (const sqlite of ['node', 'bun'] as const)
    for (const side of ['gateway', 'local'] as const) {
      const outcome = await playSide(side, sqlite, fixture);
      runs[`${side}-${sqlite}`] = outcome;
      writeFileSync(
        join(dir, 'outcomes', `${fixture}.${side}.${sqlite}.json`),
        JSON.stringify(compared(outcome), null, 1),
      );
    }
  const sides = split(diff(compared(runs['gateway-bun']!), compared(runs['local-bun']!)));
  const sqlites = split([
    ...diff(compared(runs['gateway-node']!), compared(runs['gateway-bun']!)),
    ...diff(compared(runs['local-node']!), compared(runs['local-bun']!)),
  ]);
  const row = {
    fixture,
    events: runs['local-bun']!.taken.length,
    items: runs['local-bun']!.items.length,
    kinds: runs['local-bun']!.taken.map((event) => event.kind).join(' '),
    sideDiffs: sides,
    sqliteDiffs: sqlites,
  };
  summary.push(row);
  console.log(
    `${fixture.padEnd(24)} events ${String(row.events).padStart(3)} items ${String(row.items).padStart(3)}  gateway↔local: ${sides.real.length ? `${sides.real.length} DIFF` : 'same'} (ts-only ${sides.timestampPaths.length} paths)  node↔bun sqlite: ${sqlites.real.length ? `${sqlites.real.length} DIFF` : 'same'}`,
  );
  for (const d of sides.real.slice(0, 12))
    console.log(`    ${d.path}: ${JSON.stringify(d.a)?.slice(0, 140)} ≠ ${JSON.stringify(d.b)?.slice(0, 140)}`);
  for (const d of sqlites.real.slice(0, 6))
    console.log(
      `    [sqlite] ${d.path}: ${JSON.stringify(d.a)?.slice(0, 140)} ≠ ${JSON.stringify(d.b)?.slice(0, 140)}`,
    );
}
writeFileSync(
  join(dir, `summary.${runtime.split(' ')[0]}.json`),
  JSON.stringify({ runtime, at: new Date().toISOString(), summary }, null, 1),
);
