// How long the page took to open and how often it stood still, for the traffic recorder (lib/traffic-recorder.ts),
// which starts it only while it records: before that nothing is observed and nothing kept. Numbers only.

/** From the start of the page (the clock's 0) to each stage, in ms; null: not reached yet. */
export interface Opening {
  /** The first thing painted. */
  paintMs: number | null;
  /** The push channel's first ready. */
  pushMs: number | null;
  /** The first page that showed what it read, painted (app/content-shown.ts). */
  contentMs: number | null;
  /** The page was in the background before its content showed: the times say nothing about speed. */
  hidden: boolean;
}

/** Times the page drew nothing for at least STALL_MS, while in front. */
export interface Stalls {
  count: number;
  longestMs: number;
}

/**
 * Two frames this far apart are a stall: what a person feels as a hitch. Safari has no long tasks to observe, so
 * every browser is measured by its frames. A phone saving power draws every 33 ms, well below it.
 */
export const STALL_MS = 100;

/** What the browser says of its painting and of being in front; a test plays it. */
export interface PageSigns {
  /** Calls back once with the time of the first contentful paint; returns what calls it off. */
  firstPaint(found: (at: number) => void): () => void;
  /** Calls back once what is drawn now has been painted. */
  painted(run: () => void): void;
  /** Calls back at every frame; returns what ends it. */
  frames(run: () => void): () => void;
  hidden(): boolean;
  /** Calls back when the page goes to the background or comes back; returns what ends it. */
  visibility(run: () => void): () => void;
}

export class PageTiming {
  opening = unopened();
  stalls = noStalls();
  private readonly signs: PageSigns;
  private readonly now: () => number;
  private ends: (() => void)[] = [];
  /** The last frame, while the page has been in front since. */
  private lastFrame: number | undefined;
  /** What the page drew is being waited for: only the first content counts. */
  private drawing = false;

  constructor(signs: PageSigns, now: () => number) {
    this.signs = signs;
    this.now = now;
  }

  start(): void {
    this.stop();
    this.opening.hidden = this.signs.hidden();
    this.ends = [
      this.signs.firstPaint((at) => (this.opening.paintMs = at)),
      this.signs.frames(() => this.frame()),
      this.signs.visibility(() => this.visibilityChanged()),
    ];
  }

  /** Observes nothing any more and forgets what it saw. */
  stop(): void {
    for (const end of this.ends.splice(0)) end();
    this.opening = unopened();
    this.stalls = noStalls();
    this.lastFrame = undefined;
    this.drawing = false;
  }

  pushReady(): void {
    this.opening.pushMs ??= this.now();
  }

  contentDrawn(): void {
    if (this.drawing) return;
    this.drawing = true;
    const { opening } = this;
    this.signs.painted(() => (opening.contentMs = this.now()));
  }

  /** Counts from now; how the page opened stays as it was. */
  restartStalls(): void {
    this.stalls = noStalls();
    this.lastFrame = undefined;
  }

  private frame(): void {
    if (this.signs.hidden()) return;
    const at = this.now();
    const gap = this.lastFrame === undefined ? 0 : at - this.lastFrame;
    this.lastFrame = at;
    if (gap < STALL_MS) return;
    this.stalls.count += 1;
    this.stalls.longestMs = Math.max(this.stalls.longestMs, gap);
  }

  /** The time in the background is no stall, whichever comes first on return: this or a frame. */
  private visibilityChanged(): void {
    this.lastFrame = undefined;
    if (this.signs.hidden() && this.opening.contentMs === null) this.opening.hidden = true;
  }
}

function unopened(): Opening {
  return { paintMs: null, pushMs: null, contentMs: null, hidden: false };
}

function noStalls(): Stalls {
  return { count: 0, longestMs: 0 };
}

/** The page's own signs. */
export const browserSigns: PageSigns = {
  firstPaint(found) {
    if (typeof PerformanceObserver === 'undefined') return () => {};
    const observer = new PerformanceObserver((list) => {
      const paint = list.getEntriesByName('first-contentful-paint')[0];
      if (!paint) return;
      observer.disconnect();
      found(paint.startTime);
    });
    observer.observe({ type: 'paint', buffered: true });
    return () => observer.disconnect();
  },
  painted: (run) => void requestAnimationFrame(() => setTimeout(run)),
  frames(run) {
    let asked = requestAnimationFrame(function next() {
      asked = requestAnimationFrame(next);
      run();
    });
    return () => cancelAnimationFrame(asked);
  },
  hidden: () => document.visibilityState === 'hidden',
  visibility(run) {
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  },
};
