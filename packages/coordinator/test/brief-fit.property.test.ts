import { describe, expect, it } from '@vibench/test-kit';
import { fit, piece, type Part, type Step } from '../src/composer/brief.ts';
import { fc } from './support/property.ts';

// A differential test (kb/docs/testing.md): the brief's length kept along the way by fit (by the rules of
// composeBrief, without composing) and the length of what composeBrief then makes must agree, for any
// pieces and any order of steps; and the steps stop at the first state within the budget.

const text = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 30 }),
  fc
    .array(fc.constantFrom('😀', '👩‍👩‍👧', '中文', 'é', '\n', '\n\n', ' ', 'word'), { maxLength: 8 })
    .map((p) => p.join('')),
);

const draw = fc.record({
  head: fc.array(text, { maxLength: 3 }),
  parts: fc.array(
    fc.record({
      title: fc.option(text, { nil: null }),
      pieces: fc.array(fc.array(text, { minLength: 1, maxLength: 3 }), { maxLength: 5 }),
      omitted: fc.boolean(),
    }),
    { maxLength: 4 },
  ),
  steps: fc.array(
    fc.tuple(fc.nat(), fc.nat(), fc.oneof(fc.constant('gone' as const), fc.integer({ min: 1, max: 2 }))),
    {
      maxLength: 20,
    },
  ),
  budget: fc.integer({ min: 0, max: 400 }),
  free: fc.nat({ max: 10 }),
});

const points = (s: string) => Array.from(s).length;

describe('fit', () => {
  it('counts what composeBrief makes; stops at the first state within the budget', () => {
    fc.assert(
      fc.property(draw, ({ head, parts: drawn, steps: picks, budget, free }) => {
        const parts: Part[] = drawn.map((d) => ({
          title: d.title,
          pieces: d.pieces.map((forms, n) => piece(`E:${n}`, forms, n + 1)),
          omitted: d.omitted ? (count, next) => `${count} left out before ${next ?? 'the end'}.` : undefined,
        }));
        const all = parts.flatMap((part) => part.pieces.map((p) => [part, p] as const));
        const steps: Step[] = all.length ? picks.map(([a, , to]) => [...all[a % all.length]!, to]) : [];
        const { text: out, counted } = fit(head, parts, steps, budget, free);
        expect(counted).toBe(points(out) - free);
        // Over the budget only when no step was left that would still change something.
        if (counted > budget)
          for (const [, p, to] of steps)
            expect(p.gone || (to !== 'gone' && (p.form >= to || to >= p.forms.length))).toBe(true);
      }),
    );
  });
});
