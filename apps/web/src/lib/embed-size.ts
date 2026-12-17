import { type PageSize, readPageSize } from '@vibench/connection/artifact-page';

// The size of the frame an embedded preview shows an HTML artifact in
// (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md). The page is laid out as on a desktop,
// in a frame 1280 wide that takes no pointer and never scrolls, so the frame has to be as high as the
// page: the page reports its size (PAGE_MEASURE_SCRIPT, through the sandbox's shell on the hosted
// page) and the frame grows to it. A page whose size follows the viewport (a first screen of
// `100vh` over the rest, `110vh`) would grow with every resize, and no frame holds all of it: it is
// shown in the frame it started in, its first screen only, and the card says so. What tells such a
// page from one that grew by itself is the report the script sends after every resize, measured in
// the new viewport (`converge`). All of it is pure: the time is given, the component keeps the state
// and sets the frame's size from it.
//
// Two sizes come out, both in the page's own CSS pixels:
// - `frame`, the frame's layout size: from 1280 × 800, it only grows, never past 2560 × 16000, and
//   is resized at most 12 times. It never shrinks to what a page reports, or a page as high as half
//   its viewport would fold up to nothing; it only goes back to 1280 × 800, for a page that follows it.
// - `content`, what of the frame is the page, and so what the box shows and fits to its width: as
//   wide as the frame, as high as the page last said, the frame's height at most. A page shorter
//   than 800 is shorter than its frame.

export interface EmbedSize {
  w: number;
  h: number;
}

/** The frame an embedded page starts in: a desktop's width, which most design pages are made for. */
export const EMBED_START: EmbedSize = { w: 1280, h: 800 };
/** The largest the frame gets, whatever the page reports. */
export const EMBED_MAX: EmbedSize = { w: 2560, h: 16000 };
/** How many times a frame is resized at most. */
export const EMBED_RESIZE_LIMIT = 12;
/** How soon after a resize a report measured in another viewport than the frame's is taken for its consequence. */
export const EMBED_FEEDBACK_MS = 500;
/** How far a report's viewport may be from the frame's size and still be the frame's (a zoomed window rounds). */
const SAME_VIEWPORT = 1;

/** Where one mounted frame stands. Made by startSizing, moved on by converge only. */
export interface EmbedSizing {
  /** The frame's width and height, as its style has them. */
  frame: EmbedSize;
  /** The page's size within the frame; undefined until it reported once, unless a size was remembered. */
  content: EmbedSize | undefined;
  /** The size remembered when the frame was mounted: the content is never less. */
  floor: EmbedSize | undefined;
  resizes: number;
  /** When the frame was last resized, and by how much (less than nothing when it went back to the start). */
  resizedAt: number;
  grew: EmbedSize;
  /** Since the last resize the page reported from the new viewport and fitted the frame: what overflows from now on, it grew by itself. */
  settled: boolean;
  /**
   * The frame went back to EMBED_START to ask whether the page follows it: the size the page had
   * reported that looked like it, 0 in a dimension that did not. The next report from that viewport
   * answers.
   */
  asked: EmbedSize | undefined;
  /** The page's size follows its viewport: the frame stays at EMBED_START, and what is seen is the page's first screen. */
  firstScreen: boolean;
}

/**
 * A frame just mounted. `remembered` is the content's size from the last time this file was shown
 * (rememberedSize): the content starts there and stays at least there, so the box is as high as it
 * was at once and does not move while the page is measured again. The frame itself starts at
 * 1280 × 800 every time. `firstScreen`: the page was found to follow its viewport then
 * (rememberedFirstScreen); it is shown so at once, and the frame is never resized.
 */
export function startSizing(remembered?: EmbedSize, firstScreen = false): EmbedSizing {
  return {
    frame: EMBED_START,
    content: remembered,
    floor: firstScreen ? undefined : remembered,
    resizes: 0,
    resizedAt: Number.NEGATIVE_INFINITY,
    grew: { w: 0, h: 0 },
    settled: false,
    asked: undefined,
    firstScreen,
  };
}

/**
 * The sizing after a report that came at `now` (any clock in milliseconds that only goes on, the
 * same for every call); the same object when the report changes nothing.
 *
 * The report's numbers are first kept within EMBED_MAX and rounded up; one from a frame not laid
 * out (a viewport of 0) is not counted. The frame grows to what the page reports, at most
 * EMBED_RESIZE_LIMIT times. What it must not grow to is a page that is larger because its frame is:
 * after a resize, the page overflows again by at least half of what the resize added (in height or
 * in width). The script reports once after every resize, measured in the new viewport (`vw`, `vh`
 * are the frame's size then), and that report tells the two apart:
 * - the page fits: its size is its own. Whatever it overflows by later, however soon, it grew by
 *   itself (an image arrived), and the frame follows.
 * - the page overflows by that much: it follows the frame, or it grew by itself in the same moment.
 *   The frame goes back to EMBED_START to ask, and the next report from that viewport answers:
 *   smaller than what was reported in the larger frame, the page follows its viewport. The frame
 *   stays at EMBED_START for good, and the page's first screen is all that is seen (`firstScreen`).
 *   As large as it was, the page grew by itself, and the frame grows to it.
 * A report measured in another viewport than the frame's (sent before the page saw the resize) says
 * nothing certain: one that overflows by that much within EMBED_FEEDBACK_MS of the resize is not
 * followed, the report from the new viewport is on its way; while the frame is asking, none counts.
 */
export function converge(sizing: EmbedSizing, report: PageSize, now: number): EmbedSizing {
  if (report.vw <= 0 || report.vh <= 0) return sizing;
  const said = { w: Math.min(EMBED_MAX.w, Math.ceil(report.w)), h: Math.min(EMBED_MAX.h, Math.ceil(report.h)) };
  if (sizing.firstScreen) return showing(sizing, firstScreenOf(said));
  const { frame, asked } = sizing;
  const fresh = Math.abs(report.vw - frame.w) <= SAME_VIEWPORT && Math.abs(report.vh - frame.h) <= SAME_VIEWPORT;
  if (!asked) return followed(sizing, said, fresh, now);
  if (!fresh) return sizing;
  if (said.w < asked.w || said.h < asked.h) {
    return { ...sizing, asked: undefined, firstScreen: true, content: firstScreenOf(said) };
  }
  return followed({ ...sizing, asked: undefined, settled: true }, said, fresh, now);
}

/** The sizing of a frame that is not asking, after the page said `said`, in the frame's present viewport (`fresh`) or another. */
function followed(sizing: EmbedSizing, said: EmbedSize, fresh: boolean, now: number): EmbedSizing {
  const { frame, grew } = sizing;
  const over = { w: said.w - frame.w, h: said.h - frame.h };
  if (over.w <= 0 && over.h <= 0) {
    const shown = showing(sizing, contentIn(sizing, frame, said));
    return fresh && sizing.resizes > 0 && !sizing.settled ? { ...shown, settled: true } : shown;
  }
  if (sizing.resizes >= EMBED_RESIZE_LIMIT) return showing(sizing, contentIn(sizing, frame, said));
  /** Where the page overflows by as much as a page that follows its frame would. */
  const much = {
    w: over.w > 0 && grew.w > 0 && over.w >= grew.w / 2,
    h: over.h > 0 && grew.h > 0 && over.h >= grew.h / 2,
  };
  if (sizing.settled || !(much.w || much.h)) {
    return resized(sizing, { w: Math.max(frame.w, said.w), h: Math.max(frame.h, said.h) }, said, now);
  }
  if (fresh) {
    const asking = resized(sizing, EMBED_START, said, now);
    return { ...asking, asked: { w: much.w ? said.w : 0, h: much.h ? said.h : 0 } };
  }
  if (now - sizing.resizedAt < EMBED_FEEDBACK_MS) return showing(sizing, contentIn(sizing, frame, said));
  return resized(sizing, { w: Math.max(frame.w, said.w), h: Math.max(frame.h, said.h) }, said, now);
}

/** The sizing with its frame set to `frame`, which the page that said `said` now shows in. */
function resized(sizing: EmbedSizing, frame: EmbedSize, said: EmbedSize, now: number): EmbedSizing {
  return {
    ...sizing,
    frame,
    content: contentIn(sizing, frame, said),
    resizes: sizing.resizes + 1,
    resizedAt: now,
    grew: { w: frame.w - sizing.frame.w, h: frame.h - sizing.frame.h },
    settled: false,
  };
}

/** The sizing with `content` as what is seen; the same object when that is what it has. */
function showing(sizing: EmbedSizing, content: EmbedSize): EmbedSizing {
  return sizing.content && sameSize(sizing.content, content) ? sizing : { ...sizing, content };
}

/** What of `frame` is the page that said `said`: never less than what was remembered when the frame was mounted. */
function contentIn(sizing: EmbedSizing, frame: EmbedSize, said: EmbedSize): EmbedSize {
  return {
    w: Math.max(frame.w, sizing.floor?.w ?? 0),
    h: Math.max(Math.min(frame.h, said.h), sizing.floor?.h ?? 0),
  };
}

/** What is seen of a page that follows its viewport: the frame it started in, or less of it when the page is lower. */
function firstScreenOf(said: EmbedSize): EmbedSize {
  return { w: EMBED_START.w, h: Math.min(EMBED_START.h, said.h) };
}

function sameSize(a: EmbedSize, b: EmbedSize): boolean {
  return a.w === b.w && a.h === b.h;
}

/**
 * The size in a message to the Mac's own page from the frame it shows an embedded page in
 * (`sandbox="allow-scripts"`, `src` at api.embedUrl): only from that frame's own window (`frame`,
 * its contentWindow), at the opaque origin such a frame has ("null"), and only what readPageSize
 * reads. The hosted page's sizes come through its sandbox instead (SandboxView's `onSize`).
 */
export function framedPageSize(event: { origin: string; source: unknown; data: unknown }, frame: unknown): PageSize | undefined {
  if (frame == null || event.source !== frame || event.origin !== 'null') return undefined;
  return readPageSize(event.data);
}

/** How many files' sizes are remembered at most. */
export const EMBED_SIZES_KEPT = 200;

/** By file id: a version of an artifact is a file of its own, and a file's content does not change under its id. */
const remembered = new Map<string, { size: EmbedSize; firstScreen: boolean }>();

/** The content's size the last time this file was shown on this page, if it was. */
export function rememberedSize(fileId: string): EmbedSize | undefined {
  return remembered.get(fileId)?.size;
}

/** Whether that size was the first screen of a page that follows its viewport (`EmbedSizing.firstScreen`). */
export function rememberedFirstScreen(fileId: string): boolean {
  return remembered.get(fileId)?.firstScreen ?? false;
}

/**
 * Remembers a file's content size (an HTML page's `content`, an image's natural size), and whether
 * it is only a page's first screen, for the next time it is mounted: scrolled away and back, the box
 * is at once as high as it was, and a page that follows its viewport is not measured again. Kept in
 * memory only, for the EMBED_SIZES_KEPT files recorded last.
 */
export function rememberSize(fileId: string, size: EmbedSize, firstScreen = false): void {
  remembered.delete(fileId);
  remembered.set(fileId, { size, firstScreen });
  for (const oldest of remembered.keys()) {
    if (remembered.size <= EMBED_SIZES_KEPT) break;
    remembered.delete(oldest);
  }
}

/**
 * Forgets every size: each story starts from its own world (.storybook/preview.tsx). Kept, a page
 * a story before found to follow its viewport would show its first-screen line before its frame is
 * mounted, and a story would go another way after another story than alone.
 */
export function forgetEmbedSizes(): void {
  remembered.clear();
}
