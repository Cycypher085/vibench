// Reading again without a push having said so, for what a lost push left behind
// (kb/plans/coordinator/first-ui.md「粗刷新、分页和连接代次」6): at once when the page comes back in
// front, and every so often while it can be seen. Nothing runs while it is hidden or while the
// versions differ; whatever reads merges with the read already on its way (lib/coordinator-sync.ts).

/** How often a visible Coordinator page reads again, unless the build says otherwise. */
export const CATCH_UP_MS = 30_000;

interface Visible extends Pick<EventTarget, 'addEventListener' | 'removeEventListener'> {
  visibilityState: DocumentVisibilityState;
}

export interface CatchUpOptions {
  run: () => void;
  intervalMs: number;
  /** `document`, or what stands for it in a test. */
  page: Visible;
  /** False while the page must not read, e.g. the versions differ. */
  allowed?: () => boolean;
}

/** Starts reading again; the returned function stops it. */
export function startCatchUp({ run, intervalMs, page, allowed = () => true }: CatchUpOptions): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = () => {
    if (allowed()) run();
  };
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const start = () => {
    stop();
    timer = setInterval(tick, intervalMs);
  };
  const shown = () => {
    if (page.visibilityState !== 'visible') {
      stop();
      return;
    }
    tick();
    start();
  };
  if (page.visibilityState === 'visible') start();
  page.addEventListener('visibilitychange', shown);
  return () => {
    stop();
    page.removeEventListener('visibilitychange', shown);
  };
}
