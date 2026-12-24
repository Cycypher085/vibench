import { composeBrief } from '@vibench/prompts';
import { describe, expect, it } from '@vibench/test-kit';
import { fit, piece, type Part, type Piece, type Step } from '../src/composer/brief.ts';
import { fc } from './support/property.ts';

// Differential tests (kb/docs/testing.md). The brief's length kept along the way by fit (by the rules of
// composeBrief, without composing) and the length of what composeBrief then makes must agree, for any
// pieces and any order of steps; and the steps stop at the first state within the budget. fit keeps the
// length by the step: it must do what composing and counting the whole brief before every step does.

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
      pieces: fc.array(
        fc.record({
          forms: fc.array(text, { minLength: 1, maxLength: 3 }),
          // Now and then left out before the first step.
          gone: fc.nat({ max: 7 }).map((n) => n === 7),
          count: fc.integer({ min: 1, max: 12 }),
        }),
        { maxLength: 6 },
      ),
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
type Drawn = typeof draw extends fc.Arbitrary<infer T> ? T : never;

const points = (s: string) => Array.from(s).length;

/** The parts and steps of a draw, new each time: fit changes the pieces. The ids differ in length, as the note has one. */
function build({ parts: drawn, steps: picks }: Drawn): { parts: Part[]; steps: Step[] } {
  const parts: Part[] = drawn.map((d) => ({
    title: d.title,
    pieces: d.pieces.map((p, n) => ({ ...piece(`E:${10 ** n}`, p.forms, p.count), gone: p.gone })),
    omitted: d.omitted ? (count, next) => `${count} left out before ${next ?? 'the end'}.` : undefined,
  }));
  const all = parts.flatMap((part) => part.pieces.map((p) => [part, p] as const));
  return { parts, steps: all.length ? picks.map(([a, , to]) => [...all[a % all.length]!, to]) : [] };
}

/** fit the plain way: the whole brief composed and counted before every step. */
function plainFit(head: string[], parts: Part[], steps: Step[], budget: number, free: number) {
  const items = ({ pieces, omitted }: Part) => {
    const first = pieces.findIndex((p) => p.gone);
    const count = pieces.reduce((sum, p) => sum + (p.gone ? p.count : 0), 0);
    return pieces.flatMap((p, n) => {
      if (!p.gone) return [p.forms[p.form]!];
      return n === first && omitted ? [omitted(count, pieces.slice(n).find((q) => !q.gone)?.id)] : [];
    });
  };
  const compose = () => composeBrief({ head, sections: parts.map((p) => ({ title: p.title, items: items(p) })) });
  for (const [, p, to] of steps) {
    if (points(compose()) - free <= budget) break;
    if (to === 'gone') p.gone = true;
    else if (!p.gone && to > p.form && to < p.forms.length) p.form = to;
  }
  return { text: compose(), counted: points(compose()) - free };
}

const states = (parts: Part[]) => parts.map((part) => part.pieces.map((p) => [p.form, p.gone]));

describe('fit', () => {
  it('counts what composeBrief makes; stops at the first state within the budget', () => {
    fc.assert(
      fc.property(draw, (drawn) => {
        const { head, budget, free } = drawn;
        const { parts, steps } = build(drawn);
        const { text: out, counted } = fit(head, parts, steps, budget, free);
        expect(counted).toBe(points(out) - free);
        // Over the budget only when no step was left that would still change something.
        if (counted > budget)
          for (const [, p, to] of steps)
            expect(p.gone || (to !== 'gone' && (p.form >= to || to >= p.forms.length))).toBe(true);
      }),
    );
  });

  it('does what counting the whole brief before every step does', () => {
    fc.assert(
      fc.property(draw, (drawn) => {
        const { head, budget, free } = drawn;
        const [ours, plain] = [build(drawn), build(drawn)];
        expect(fit(head, ours.parts, ours.steps, budget, free)).toEqual(
          plainFit(head, plain.parts, plain.steps, budget, free),
        );
        expect(states(ours.parts)).toEqual(states(plain.parts));
      }),
    );
  });

  it('reads the pieces in proportion to how many there are, not to its square', () => {
    /** How often fit reads anything of n pieces when every one is shortened, then left out. */
    const reads = (n: number) => {
      let count = 0;
      const counting = (p: Piece) =>
        new Proxy(p, {
          get: (target, key) => {
            count++;
            return target[key as keyof Piece];
          },
        });
      const pieces = Array.from({ length: n }, (_, i) => counting(piece(`E:${i}`, ['a whole entry', 'a line'])));
      const part: Part = { title: 'History', pieces, omitted: (left) => `${left} left out.` };
      // Two kinds one after the other, each from the earliest, as the Router's brief goes.
      const kinds = [pieces.filter((_, i) => i % 2), pieces.filter((_, i) => i % 2 === 0)];
      const steps = kinds.flatMap((kind) =>
        ([1, 'gone'] as const).flatMap((to) => kind.map((p): Step => [part, p, to])),
      );
      fit([], [part], steps, 0);
      return count;
    };
    expect(reads(2000) / reads(200)).toBeLessThanOrEqual(15);
  });
});
