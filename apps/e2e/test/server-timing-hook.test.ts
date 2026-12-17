// The shorter Server timings of the hosted checks (src/hosted/server-timing-hook.ts) still find what
// they replace in the Server's source; when one does not, the checks that use it would not start.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TIMINGS, withTiming } from '../src/hosted/server-timing-hook.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

describe('server timing hook', () => {
  it.each(TIMINGS.map((timing) => [timing.env, timing] as const))(
    '%s replaces its constant in the Server',
    (_, timing) => {
      const source = readFileSync(join(ROOT, timing.module), 'utf8');
      const changed = withTiming(source, timing, 1234);
      expect(changed).toContain(timing.replacement(1234));
      expect(changed).not.toContain(timing.expression);
    },
  );

  it('a source without the expression, or with it twice, is refused', () => {
    const [timing] = TIMINGS;
    expect(() => withTiming('const OTHER = 1;', timing!, 5)).toThrow(/no longer says/);
    expect(() => withTiming(`${timing!.expression}\n${timing!.expression}`, timing!, 5)).toThrow(/exactly once/);
  });
});
