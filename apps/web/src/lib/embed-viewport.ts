import type { EmbedSize } from './embed-size.ts';

// The box of an embedded preview and what is seen in it
// (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md). The box is as wide as the plan's text
// and as high as its content at fit-width, half a screen at most. What it shows (an HTML page's
// frame, an image) is the content, drawn at its own size and moved by one CSS transform,
// `translate(x, y) scale(s)` about its top left corner: fit to the box's width to begin with; on a
// desktop the reader zooms about a point and pans, never past the content's edges. Pure numbers
// here, taken from the prototype (research/embed-prototype.md); the components (features/
// artifact-embed/) hold the state and the pointer.
//
// Lengths of the box are CSS pixels of the plan's page; the content's are its own (EmbedSize: an
// embedded page's `content` of lib/embed-size.ts, an image's natural size). `s` turns the second
// into the first.

/** How the content is placed in the box: a point (cx, cy) of it is drawn at (x + cx·s, y + cy·s) of the box. */
export interface EmbedView {
  s: number;
  x: number;
  y: number;
}

/** The box's inner size and the content's. */
export interface EmbedGeometry {
  box: EmbedSize;
  content: EmbedSize;
}

/** What + multiplies the scale by; − divides by it. */
export const EMBED_ZOOM_STEP = 1.25;
/** The largest scale: three of the box's pixels to one of the content's. */
export const EMBED_ZOOM_MAX = 3;
/** The smallest scale is fit-width divided by this, unless the whole content fits the box before that. */
const EMBED_ZOOM_OUT = 4;
/** The box is never lower than this: the buttons in its corner need the room. */
export const EMBED_BOX_MIN = 80;
/** Nor is the box's limit, in the lowest window. */
const EMBED_CAP_MIN = 240;

/** The highest a box gets in a window (or on a screen) this high: half of it. */
export function embedCap(windowHeight: number): number {
  return Math.max(EMBED_CAP_MIN, Math.round(windowHeight / 2));
}

/** Fit-width: the scale at which content this wide is as wide as the box; content narrower than the box is not enlarged. */
export function fitScale(width: number, content: EmbedSize): number {
  return content.w > width ? width / content.w : 1;
}

/** The content's height at fit-width in whole pixels, rounded up: a box this high shows all of it. */
function fittedHeight(content: EmbedSize, width: number): number {
  return Math.ceil(content.h * fitScale(width, content) - 1e-6);
}

/**
 * How high the box is, `width` wide, `cap` at most (embedCap). Before the content's size is known
 * (or the box's width), the cap: the box can then only get lower once, never push the text below
 * it down. Known: the content's height at fit-width, between EMBED_BOX_MIN and the cap.
 */
export function boxHeight(content: EmbedSize | undefined, width: number, cap: number): number {
  if (!content || width <= 0) return cap;
  return Math.min(cap, Math.max(EMBED_BOX_MIN, fittedHeight(content, width)));
}

/** Whether the content at fit-width is higher than its box: a thumbnail then fades out at its bottom. */
export function cutOff(content: EmbedSize | undefined, width: number, cap: number): boolean {
  return content !== undefined && width > 0 && fittedHeight(content, width) > cap;
}

/** The view to begin with, and after 适应宽度: fit to the box's width, from the top; narrower content in the middle. */
export function fit(geometry: EmbedGeometry): EmbedView {
  return placed({ s: fitScale(geometry.box.w, geometry.content), x: 0, y: 0 }, geometry);
}

/**
 * The scales a view may have. Out: until the whole content is in the box, but no further than
 * fit-width / EMBED_ZOOM_OUT, and never when fit-width shows it all already. In: EMBED_ZOOM_MAX.
 */
export function zoomRange({ box, content }: EmbedGeometry): { min: number; max: number } {
  const fitted = fitScale(box.w, content);
  const whole = content.h > 0 ? box.h / content.h : fitted;
  return { min: Math.min(fitted, Math.max(whole, fitted / EMBED_ZOOM_OUT)), max: EMBED_ZOOM_MAX };
}

/**
 * `view` within what the geometry allows now (the box or the content changed size): its scale in
 * range, nothing shown past the content's edges. Content narrower than the box sits in the middle,
 * lower than the box at the top. A view never touched (undefined) is fit-width.
 */
export function clampView(view: EmbedView | undefined, geometry: EmbedGeometry): EmbedView {
  if (!view) return fit(geometry);
  const { min, max } = zoomRange(geometry);
  return placed({ ...view, s: Math.min(max, Math.max(min, view.s)) }, geometry);
}

/** `view` (its scale as it is) moved to where the content's edges allow. */
function placed(view: EmbedView, { box, content }: EmbedGeometry): EmbedView {
  const width = content.w * view.s;
  const height = content.h * view.s;
  return {
    s: view.s,
    x: width <= box.w ? (box.w - width) / 2 : Math.min(0, Math.max(box.w - width, view.x)),
    y: height <= box.h ? 0 : Math.min(0, Math.max(box.h - height, view.y)),
  };
}

/**
 * The view zoomed by `factor` about `point` (in the box's pixels, from its top left corner): what
 * of the content is under the point stays under it, as far as the edges allow. The scale stays in
 * zoomRange. undefined is fit-width.
 */
export function zoomAt(
  view: EmbedView | undefined,
  point: { x: number; y: number },
  factor: number,
  geometry: EmbedGeometry,
): EmbedView {
  const from = clampView(view, geometry);
  const { min, max } = zoomRange(geometry);
  const s = Math.min(max, Math.max(min, from.s * factor));
  const by = s / from.s;
  return placed({ s, x: point.x - (point.x - from.x) * by, y: point.y - (point.y - from.y) * by }, geometry);
}

/** The + and − buttons: one EMBED_ZOOM_STEP in or out, about the box's middle. */
export function zoomStep(view: EmbedView | undefined, direction: 'in' | 'out', geometry: EmbedGeometry): EmbedView {
  const middle = { x: geometry.box.w / 2, y: geometry.box.h / 2 };
  return zoomAt(view, middle, direction === 'in' ? EMBED_ZOOM_STEP : 1 / EMBED_ZOOM_STEP, geometry);
}

/**
 * The view moved by (dx, dy) of the box's pixels, as a drag moves it; never past the content's
 * edges. For a drag, give the view the drag started from and the pointer's whole way since: moved
 * step by step, a pointer taken past an edge and back would bring the content with it at once.
 */
export function pan(view: EmbedView | undefined, dx: number, dy: number, geometry: EmbedGeometry): EmbedView {
  const from = clampView(view, geometry);
  return placed({ s: from.s, x: from.x + dx, y: from.y + dy }, geometry);
}

/** A wheel event's numbers: `deltaMode` 0 counts pixels, 1 lines. */
export interface Wheel {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}

const LINE = 16;

/**
 * What a wheel does to the view while the box is being worked in, the pointer at `point`: up and
 * down zooms about the pointer (a pinch on a trackpad comes as a wheel with ctrlKey and small
 * numbers, and counts for more), left and right pans.
 */
export function wheelView(view: EmbedView | undefined, wheel: Wheel, point: { x: number; y: number }, geometry: EmbedGeometry): EmbedView {
  const unit = wheel.deltaMode === 1 ? LINE : 1;
  const across = wheel.deltaX === 0 ? clampView(view, geometry) : pan(view, -wheel.deltaX * unit, 0, geometry);
  if (wheel.deltaY === 0) return across;
  return zoomAt(across, point, Math.exp(-wheel.deltaY * unit * (wheel.ctrlKey ? 0.01 : 0.0015)), geometry);
}
