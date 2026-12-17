// Q4: the 11 recordings through one side under coverage. Q4_SIDE=local (default) or gateway.
// Run: bun test --coverage --coverage-reporter=lcov --coverage-dir=<dir> q4-replay.test.ts
import { expect, it } from 'bun:test';
import { FIXTURES, playSide, type Side } from './lib/parity.ts';

const side = (process.env.Q4_SIDE ?? 'local') as Side;

for (const fixture of FIXTURES)
  it(`${side} ${fixture}`, async () => {
    const outcome = await playSide(side, 'bun', fixture);
    expect(outcome.taken.map((event) => event.kind)).toContain('ended');
  });
