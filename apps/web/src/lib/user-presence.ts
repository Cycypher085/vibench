// Whether the user is at a desktop page, not only the page on screen
// (kb/plans/2026-12-14-coordinator-walkthrough-fixes/desktop-read-position.md): a work page is often left
// open on a large screen while nobody looks, and what arrives then must not count as read. Time, focus and
// what is listened on are given from outside, as lib/catch-up.ts takes `document`.
//
// Not lib/page-presence.ts, which is what the browser says of the network and of the page coming back.

/** How long after the last thing done the user still counts as there. */
export const PRESENCE_MS = 60_000;

/** Present: the page is visible, the window has focus, and something was done within PRESENCE_MS. */
export function present(state: { visible: boolean; focused: boolean; lastActivity: number }, now: number): boolean {
  return state.visible && state.focused && now - state.lastActivity <= PRESENCE_MS;
}

type Listening = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/** `document`, or what stands for it in a test. */
interface PageLike extends Listening {
  readonly visibilityState: DocumentVisibilityState;
}

/** `window`, or what stands for it in a test. */
type WindowLike = Listening;

/** The clock and the window's focus: the runtime's, stood in for in the story tests. */
export interface PresenceClock {
  now: () => number;
  /** `document.hasFocus()`, or what stands for it. */
  focused: () => boolean;
}

export interface PresenceSources extends PresenceClock {
  page: PageLike;
  win: WindowLike;
}

// Not `scroll`: the Thread scrolls itself to follow what arrives, and that is nobody being there. Wheels,
// keys, touches and clicks on a scroll bar are what a person's scrolling starts with.
const DONE = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
/** A click or a key press may have closed what covered the Thread: another look each time. */
const ACTS: ReadonlySet<string> = new Set(['pointerdown', 'keydown']);

function input(event: Event): boolean {
  // The page moving under a resting pointer is not the user.
  return event.type !== 'pointermove' || !!(event as PointerEvent).movementX || !!(event as PointerEvent).movementY;
}

const REPORT_MS = 15_000;

function nextReport(sent: number | null, acted: number | null, now: number, ready: boolean) {
  if (!ready || acted === null || now < acted || now - acted > 600_000) return null;
  return { delay: sent === null ? 0 : Math.max(0, sent + REPORT_MS - now), idleMs: now - acted };
}

/** Only real input on the current work page counts. Never send a heartbeat on mount, focus or reconnect. */
export function reportActivity(
  { now, focused, page }: PresenceSources,
  online: () => boolean,
  report: (idleMs: number) => void,
): () => void {
  let sent: number | null = null;
  let acted: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ready = () => page.visibilityState === 'visible' && focused() && online();
  const flush = () => {
    timer = undefined;
    const at = now();
    const next = nextReport(sent, acted, at, ready());
    if (next && next.delay > 0) {
      timer = setTimeout(flush, next.delay);
      return;
    }
    acted = null;
    if (!next) return;
    sent = at;
    report(next.idleMs);
  };
  const done = (event: Event) => {
    if (!input(event) || !ready()) return;
    acted = now();
    if (timer === undefined) flush();
  };
  const options = { passive: true, capture: true };
  for (const type of DONE) page.addEventListener(type, done, options);
  return () => {
    clearTimeout(timer);
    for (const type of DONE) page.removeEventListener(type, done, options);
  };
}

/** Watches for the user. `back`: they returned after being away. `acted`: a click or a key press. */
export function watchPresence(
  sources: PresenceSources,
  on: { back: () => void; acted: () => void },
): { present: () => boolean; stop: () => void } {
  const { now, focused, page, win } = sources;
  // What was last seen of the page and the window: whether the user was there before this event is
  // judged by it, since by the time `focus` fires the window already has focus again.
  const seen = { visible: page.visibilityState === 'visible', focused: focused() };
  let lastActivity = seen.visible && seen.focused ? now() : Number.NEGATIVE_INFINITY;
  const look = () => {
    seen.visible = page.visibilityState === 'visible';
    seen.focused = focused();
  };
  const done = (event: Event) => {
    if (!input(event)) return;
    const at = now();
    const before = present({ ...seen, lastActivity }, at);
    look();
    lastActivity = at;
    if (!before && present({ ...seen, lastActivity }, at)) on.back();
    if (ACTS.has(event.type)) on.acted();
  };
  const visibility = (event: Event) => {
    if (page.visibilityState === 'visible') done(event);
    else look();
  };
  const blur = () => {
    seen.focused = false;
  };
  const options = { passive: true, capture: true };
  for (const type of DONE) page.addEventListener(type, done, options);
  page.addEventListener('visibilitychange', visibility);
  win.addEventListener('focus', done);
  win.addEventListener('blur', blur);
  return {
    present: () => present({ visible: page.visibilityState === 'visible', focused: focused(), lastActivity }, now()),
    stop: () => {
      for (const type of DONE) page.removeEventListener(type, done, options);
      page.removeEventListener('visibilitychange', visibility);
      win.removeEventListener('focus', done);
      win.removeEventListener('blur', blur);
    },
  };
}
