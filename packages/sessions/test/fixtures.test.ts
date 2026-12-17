import { readdirSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';

// The recorded fixtures go into the repository: nothing of the machine they were recorded on stays in
// them (review R8), and each is the recording as it was, one session.started (review R11). The paths a
// recording has are put in place of by make-fixtures.py; these are what it puts.

const DIR = join(import.meta.dirname, 'fixtures');
const PLACEHOLDERS = ['/tmp/vibench-fixture', '/Users/user/'];
/** An absolute path in a JSON string or in text: not part of a word, a file name or a ~ path. */
const ABSOLUTE =
  /(?<![\w.~-])\/(?:tmp|private|var|Users|home|opt|usr|Volumes|Library|System|etc|Applications)\/[^"\\\s)]*/g;

const fixtures = readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, text: readFileSync(join(DIR, name), 'utf8') }));

describe('the recorded fixtures', () => {
  it('are there', () => {
    expect(fixtures.length).toBeGreaterThan(0);
  });

  it.each(fixtures)('$name: only placeholder paths', ({ text }) => {
    const left = [...text.matchAll(ABSOLUTE)]
      .map(([path]) => path)
      .filter((path) => path !== '/tmp/vibench-fixture' && !PLACEHOLDERS.some((prefix) => path.startsWith(prefix)));
    expect(left).toEqual([]);
  });

  // A machine named like a placeholder word cannot be told apart from it.
  const machine = hostname().split('.')[0]!;
  it.skipIf(['host', 'user', 'repo', 'local'].includes(machine.toLowerCase())).each(fixtures)(
    '$name: not the name of this machine',
    ({ text }) => {
      const word = new RegExp(`\\b${machine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      expect(word.test(text)).toBe(false);
    },
  );

  it.each(fixtures)('$name: one session.started at most', ({ text }) => {
    const steps = (JSON.parse(text) as { steps: { event?: { name: string } }[] }).steps;
    expect(steps.filter((step) => step.event?.name === 'session.started').length).toBeLessThanOrEqual(1);
  });
});
