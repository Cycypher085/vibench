import {
  createTextAnnotator,
  type HighlightStyle,
  NOT_ANNOTATABLE_CLASS,
  type TextAnnotation,
  type TextAnnotator,
} from '@recogito/text-annotator';
import { annotatableText } from '@/lib/annotation-text.ts';
import type { Annotation } from '@/lib/api/types.ts';

// The annotation library on the plan (kb/notes/2026-09-30-annotation-library-research.md, taken
// over from another project with only comments, no highlights). The library catches the user's
// selection, turns it into `{quote, start, end}` over the container's text and back, and draws the
// marks on a layer of its own at the end of the container, never touching what React rendered.
// Everything the page does with the library goes through here, in the page's terms: annotations,
// drafts and ids, never the library's own objects.
//
// Rules from the research that this follows: the container's className never changes (the library
// adds classes to it); the popup and buttons laid over the plan are `not-annotatable`; no handler
// for `clickAnnotation` (4.2.x calls it without the event it declares, and a handler that throws
// stops the library selecting the annotation); a new plan text means a new instance, with the
// annotations found again by their quotes; the library's per-frame redraw on scroll is throttled.

export { NOT_ANNOTATABLE_CLASS };

/** A stretch of the plan the user selected and has not saved a comment on yet. */
export interface Draft {
  id: string;
  quote: string;
  start: number;
  end: number;
}

/** How a mark is drawn: a draft being written, an annotation, or one brought forward. */
export type MarkStyle = 'draft' | 'mark' | 'focused';

/** What the library selected: the mark of an annotation, or a new selection and the draft it makes. */
interface Selected {
  id: string;
  /** The selection as the page keeps it; undefined when the library has no offsets for it. */
  draft: Draft | undefined;
}

/** The library on one container, from attaching it until destroy. */
export interface AnnotationLibrary {
  /** Draws every mark again, each in the style it has now. */
  redraw: () => void;
  /** Marks these annotations, in place of whatever was marked. */
  setAnnotations: (annotations: Annotation[]) => void;
  /** Called whenever the selection changes: what is selected now, if anything. */
  onSelect: (handler: (selected: Selected | undefined) => void) => void;
  /** Where a mark is, relative to the container; undefined when it is not drawn. */
  boundsOf: (id: string) => DOMRect | undefined;
  /** A draft as the library holds it now: the user may have moved the ends of the selection since. */
  draftOf: (id: string) => Draft | undefined;
  /** Marks an annotation, in place of the draft of the same id if the library still holds it. */
  put: (annotation: Annotation) => void;
  remove: (id: string) => void;
  cancelSelected: () => void;
  setEditable: (editable: boolean) => void;
  scrollIntoView: (id: string) => void;
  /** Takes the library and the listeners it needed off the page. */
  destroy: () => void;
}

/** How often, at most, scrolling may redraw the marks; the library would redraw on every frame. */
const SCROLL_REDRAW_MS = 150;

// The marks take the colours of the panel, so they follow the theme. The library sets the fill as
// it is when no opacity is given, and the underline colour as it is.
const MARK_STYLE: HighlightStyle = {
  fill: 'color-mix(in oklch, var(--hand) 22%, transparent)',
  underlineStyle: 'solid',
  underlineColor: 'var(--ring)',
  underlineThickness: 2,
};
const STYLES: Record<MarkStyle, HighlightStyle> = {
  draft: {
    fill: 'transparent',
    underlineStyle: 'dashed',
    underlineColor: 'var(--track)',
    underlineThickness: 2,
  },
  mark: MARK_STYLE,
  focused: {
    ...MARK_STYLE,
    fill: 'color-mix(in oklch, var(--hand) 48%, transparent)',
  },
};

/**
 * Puts the library on the container that holds the rendered plan. `style` is asked for each mark
 * whenever the marks are drawn. The scroll listener the library registers on the document is held
 * back and registered again behind a throttle.
 */
export function attachAnnotationLibrary(
  container: HTMLElement,
  { editable, style }: { editable: boolean; style: (id: string) => MarkStyle },
): AnnotationLibrary {
  const styleOf = (annotation: TextAnnotation): HighlightStyle => STYLES[style(annotation.id)];
  const { result: anno, scrollListeners } = captureDocumentScrollListeners(
    (): TextAnnotator<TextAnnotation, TextAnnotation> =>
      createTextAnnotator<TextAnnotation, TextAnnotation>(container, {
        renderer: 'SPANS',
        annotatingEnabled: editable,
        style: styleOf,
      }),
  );
  let lastScroll: Event | undefined;
  const scrollRedraw = createTrailingThrottle(() => {
    for (const listener of scrollListeners) listener.call(document, lastScroll!);
  }, SCROLL_REDRAW_MS);
  const onDocumentScroll = (event: Event) => {
    lastScroll = event;
    scrollRedraw.schedule();
  };
  if (scrollListeners.length > 0) {
    document.addEventListener('scroll', onDocumentScroll, { capture: true, passive: true });
  }

  let styleRedraw: ReturnType<typeof setTimeout> | undefined;
  return {
    redraw: () => {
      anno.setStyle(styleOf);
      // 4.2.x's 10ms debounce can replace this force flag with a hover/selection
      // redraw from the same click. Reapply after that burst, including focus expiry.
      clearTimeout(styleRedraw);
      styleRedraw = setTimeout(() => anno.setStyle(styleOf), 30);
    },
    setAnnotations: (annotations) => anno.setAnnotations(annotations.map(toLibrary)),
    onSelect: (handler) =>
      anno.on('selectionChanged', (selected: TextAnnotation[]) => {
        const next = selected[0];
        handler(next && { id: next.id, draft: draftOf(next, container) });
      }),
    boundsOf: (id) => anno.state.store.getAnnotationBounds(id),
    draftOf: (id) => {
      const held = anno.getAnnotationById(id);
      return held && draftOf(held, container);
    },
    put: (annotation) => {
      // Gone from the library if the selection collapsed onto the text meanwhile.
      if (anno.getAnnotationById(annotation.id)) anno.updateAnnotation(toLibrary(annotation));
      else anno.addAnnotation(toLibrary(annotation));
    },
    remove: (id) => anno.removeAnnotation(id),
    cancelSelected: () => anno.cancelSelected(),
    setEditable: (enabled) => anno.setAnnotatingEnabled(enabled),
    scrollIntoView: (id) => anno.scrollIntoView(id),
    destroy: () => {
      clearTimeout(styleRedraw);
      scrollRedraw.cancel();
      document.removeEventListener('scroll', onDocumentScroll, true);
      anno.destroy();
    },
  };
}

function toLibrary(annotation: Pick<Annotation, 'id' | 'quote' | 'start' | 'end'>): TextAnnotation {
  const { id, quote, start, end } = annotation;
  return { id, bodies: [], target: { annotation: id, selector: [{ quote, start, end }] } };
}

/**
 * A selection as the page keeps it. A selection the library split around something not
 * annotatable becomes one stretch, from its first start to its last end.
 */
function draftOf(annotation: TextAnnotation, container: HTMLElement): Draft | undefined {
  const selectors = annotation.target.selector.filter(
    (selector) => typeof selector.start === 'number' && typeof selector.end === 'number',
  );
  if (selectors.length === 0) return undefined;
  if (selectors.length === 1) {
    const { quote, start, end } = selectors[0]!;
    return { id: annotation.id, quote, start, end };
  }
  const start = Math.min(...selectors.map((selector) => selector.start));
  const end = Math.max(...selectors.map((selector) => selector.end));
  return { id: annotation.id, quote: annotatableText(container).slice(start, end), start, end };
}

// ---- scrolling ----

interface TrailingThrottle {
  schedule: () => void;
  cancel: () => void;
}

/** Bursts of `schedule()` run `run` at most once every `intervalMs`, and always once after the last. */
function createTrailingThrottle(run: () => void, intervalMs: number): TrailingThrottle {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRunAt = 0;
  return {
    schedule: () => {
      if (timer !== undefined) return;
      timer = setTimeout(
        () => {
          timer = undefined;
          lastRunAt = Date.now();
          run();
        },
        Math.max(0, intervalMs - (Date.now() - lastRunAt)),
      );
    },
    cancel: () => {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

/**
 * Runs `create` with the document scroll listeners it registers held back and returned instead.
 * The library registers one that rebuilds every mark on every scroll event; the caller registers
 * it again behind a throttle, and removes it itself.
 */
function captureDocumentScrollListeners<T>(create: () => T): { result: T; scrollListeners: EventListener[] } {
  const scrollListeners: EventListener[] = [];
  const original = document.addEventListener;
  document.addEventListener = function (
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (type === 'scroll' && typeof listener === 'function') {
      scrollListeners.push(listener);
      return;
    }
    if (listener !== null) original.call(document, type, listener, options);
  } as typeof document.addEventListener;
  try {
    return { result: create(), scrollListeners };
  } finally {
    document.addEventListener = original;
  }
}
