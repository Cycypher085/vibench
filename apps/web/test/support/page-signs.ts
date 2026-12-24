import type { PageSigns } from '../../src/lib/page-timing.ts';

/** A page the test plays: it paints, draws frames and goes to the background when told; `watching` counts observers. */
export function playedPage() {
  const frames = new Set<() => void>();
  const visibility = new Set<() => void>();
  const paints = new Set<(at: number) => void>();
  const drawn: (() => void)[] = [];
  const held = <T>(set: Set<T>, run: T) => {
    set.add(run);
    return () => void set.delete(run);
  };
  const page = {
    hidden: false,
    get watching() {
      return frames.size + visibility.size + paints.size + drawn.length;
    },
    paint: (at: number) => paints.forEach((found) => found(at)),
    frame() {
      frames.forEach((run) => run());
      for (const run of drawn.splice(0)) run();
    },
    turn(hidden: boolean) {
      page.hidden = hidden;
      visibility.forEach((run) => run());
    },
  };
  const signs: PageSigns = {
    firstPaint: (found) => held(paints, found),
    painted: (run) => void drawn.push(run),
    frames: (run) => held(frames, run),
    hidden: () => page.hidden,
    visibility: (run) => held(visibility, run),
  };
  return { page, signs };
}
