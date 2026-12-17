import { type RefObject, useEffect, useRef, useState } from 'react';
import { annotatableText } from '@/lib/annotation-text.ts';
import type { Annotation } from '@/lib/api/types.ts';
import { type Anchoring, reanchor } from '@/lib/annotation-anchoring.ts';
import { type AnnotationLibrary, attachAnnotationLibrary, type Draft, type MarkStyle } from './annotation-library.ts';

// The annotations on the plan, between the page's React state and the annotation library
// (annotation-library.ts, which also has the rules the library is used by). What the library holds
// is kept in step with the page's list by hand: every change goes to both at once.

export { NOT_ANNOTATABLE_CLASS, type Draft } from './annotation-library.ts';

/** Where to put what opens at a stretch of text, in pixels relative to the container. */
interface Position {
  top: number;
  left: number;
  /** The width of the container, to keep what opens inside it. */
  width: number;
}

/**
 * What is open at the text: a draft just selected, or an annotation the user tapped. On a phone
 * the page takes the draft into a sheet and shows an annotation there too.
 */
export type Popup =
  | { kind: 'draft'; draft: Draft; position: Position }
  | { kind: 'view'; id: string; position: Position };

export interface PlanAnnotatorOptions {
  /** The plan's text: another text makes another instance. */
  text: string;
  /**
   * What else decides the elements the plan is drawn with (the artifacts it names, `artifactsKey`):
   * another key makes another instance too. The text nodes the marks sat on were replaced; the
   * annotations are found again by their quotes, and the text being the same, where they were.
   */
  refsKey?: string;
  /**
   * A selector for what in the plan opens something of its own on a press (an artifact's tag): a
   * press on one does not open the annotation marked over it, which opens from the list or from the
   * rest of what it marks. Selecting text from there makes a draft as anywhere.
   */
  opensItself?: string;
  /**
   * A selector for what is inside the plan's element but is not its text (an embedded preview, which
   * the library leaves alone): a press there closes what is open at the text, as a press outside
   * the plan does.
   */
  notText?: string;
  /** The page's annotations. Read when the instance is made; kept in step through the calls below. */
  annotations: Annotation[];
  /** New selections make drafts. Otherwise the marks can only be opened. */
  editable: boolean;
  /** Once, when the instance is made: where the annotations are found in the text now. */
  onAnchored: (anchoring: Anchoring) => void;
  /** Tapping a mark opens this instead of a popup (the phone's sheet). */
  onOpen?: (id: string) => void;
}

export interface PlanAnnotator {
  /** Goes on the element that holds the rendered plan; its className must never change. */
  containerRef: RefObject<HTMLDivElement | null>;
  popup: Popup | null;
  /** Closes the popup: a draft in it goes too. */
  dismiss: () => void;
  /** The draft in the popup, taken out of it to be written in elsewhere; its mark stays until it is saved or dropped. */
  takeDraft: () => Draft | undefined;
  /** Saves a comment on a draft: its mark becomes an annotation's. */
  commit: (draft: Draft, comment: string, now: string) => Annotation;
  /** Drops a draft that was taken out and not saved. */
  drop: (draft: Draft) => void;
  remove: (id: string) => void;
  /** Scrolls to an annotation's mark and brings it forward for a moment. */
  jumpTo: (id: string) => void;
}

/** How long a mark stays forward after a jump. */
const FOCUS_MS = 1600;

export function usePlanAnnotator({
  text,
  refsKey,
  opensItself,
  notText,
  annotations,
  editable,
  onAnchored,
  onOpen,
}: PlanAnnotatorOptions): PlanAnnotator {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const libraryRef = useRef<AnnotationLibrary | null>(null);
  const [popup, setPopupState] = useState<Popup | null>(null);
  // Refs carry what changes into the library's handlers, which live as long as the instance.
  const popupRef = useRef<Popup | null>(null);
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const callbacks = useRef({ onAnchored, onOpen, opensItself, notText });
  callbacks.current = { onAnchored, onOpen, opensItself, notText };
  /** The last press was on something that opens itself (`opensItself`). */
  const pressedThrough = useRef(false);
  /** The draft being written, in the popup or taken out of it: drawn dashed. */
  const draftIdRef = useRef<string | undefined>(undefined);
  /** The annotation brought forward. */
  const focusRef = useRef<{ id: string; timer?: ReturnType<typeof setTimeout> } | undefined>(undefined);

  const setPopup = (next: Popup | null) => {
    popupRef.current = next;
    draftIdRef.current = next?.kind === 'draft' ? next.draft.id : draftIdRef.current;
    setPopupState(next);
  };

  const redraw = () => {
    libraryRef.current?.redraw();
  };

  const styleOf = (id: string): MarkStyle => {
    if (id === draftIdRef.current) return 'draft';
    const focused = focusRef.current?.id === id || (popupRef.current?.kind === 'view' && popupRef.current.id === id);
    return focused ? 'focused' : 'mark';
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const library = attachAnnotationLibrary(container, { editable, style: styleOf });
    libraryRef.current = library;

    // The library places a mark by its offsets alone: find each annotation by its quote first,
    // and give the library only the ones that are found.
    const anchoring = reanchor(annotationsRef.current, annotatableText(container));
    annotationsRef.current = anchoring.annotations;
    const unplaced = new Set(anchoring.unplaced);
    library.setAnnotations(anchoring.annotations.filter((held) => !unplaced.has(held.id)));
    callbacks.current.onAnchored(anchoring);

    const positionOfSelection = (): Position => {
      const box = container.getBoundingClientRect();
      const selection = document.getSelection();
      if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
        const rect = selection.getRangeAt(selection.rangeCount - 1).getBoundingClientRect();
        return { top: rect.bottom - box.top, left: rect.left - box.left, width: box.width };
      }
      return positionOfAnnotation(draftIdRef.current ?? '');
    };
    // Tapping a mark collapses the selection; the library knows where its marks are.
    const positionOfAnnotation = (id: string): Position => {
      const box = container.getBoundingClientRect();
      const bounds = library.boundsOf(id);
      if (!bounds) return { top: 0, left: 0, width: box.width };
      return { top: bounds.bottom, left: bounds.left, width: box.width };
    };

    library.onSelect((next) => {
      const previous = popupRef.current;
      // The selection moved on from a draft nobody saved.
      if (previous?.kind === 'draft' && previous.draft.id !== next?.id) {
        library.remove(previous.draft.id);
        draftIdRef.current = undefined;
      }
      if (!next) {
        setPopup(null);
        redraw();
        return;
      }
      if (annotationsRef.current.some((held) => held.id === next.id)) {
        // The press was on what opens itself: that opens, not the mark under it. The library selects
        // a mark a moment after the press ends, before or after the click that opens the other.
        if (pressedThrough.current) {
          setPopup(null);
          library.cancelSelected();
          redraw();
          return;
        }
        if (callbacks.current.onOpen) {
          setPopup(null);
          library.cancelSelected();
          callbacks.current.onOpen(next.id);
          return;
        }
        setPopup({ kind: 'view', id: next.id, position: positionOfAnnotation(next.id) });
        redraw();
        return;
      }
      if (!next.draft) {
        library.remove(next.id);
        setPopup(null);
        return;
      }
      setPopup({ kind: 'draft', draft: next.draft, position: positionOfSelection() });
    });

    // The library only follows what happens in its container: a press anywhere else closes the popup.
    const onDocumentPointerDown = (event: PointerEvent) => {
      const current = popupRef.current;
      const target = event.target;
      const selector = callbacks.current.opensItself;
      pressedThrough.current = selector !== undefined && target instanceof Element && target.closest(selector) !== null;
      if (!current) return;
      // In the text the library follows the press. Not on what opens itself while an annotation is
      // open: the mark under it is the one selected already, so the library has nothing to say.
      const opening = pressedThrough.current && current.kind === 'view';
      const apart = callbacks.current.notText;
      const inText = target instanceof Node && container.contains(target) && !(apart && target instanceof Element && target.closest(apart));
      if (inText && !opening) return;
      if (target instanceof Element && target.closest('[data-annotation-ui]')) return;
      if (current.kind === 'draft') {
        library.remove(current.draft.id);
        draftIdRef.current = undefined;
      }
      setPopup(null);
      library.cancelSelected();
      redraw();
    };
    document.addEventListener('pointerdown', onDocumentPointerDown, true);

    return () => {
      document.removeEventListener('pointerdown', onDocumentPointerDown, true);
      clearTimeout(focusRef.current?.timer);
      focusRef.current = undefined;
      draftIdRef.current = undefined;
      libraryRef.current = null;
      setPopup(null);
      library.destroy();
    };
    // A new instance for a new text, or for the same text drawn with other elements; the annotations
    // flow through the calls below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, refsKey]);

  useEffect(() => {
    libraryRef.current?.setEditable(editable);
  }, [editable]);

  const dismiss = () => {
    const library = libraryRef.current;
    const current = popupRef.current;
    if (!library || !current) return;
    if (current.kind === 'draft') {
      library.remove(current.draft.id);
      draftIdRef.current = undefined;
    }
    setPopup(null);
    library.cancelSelected();
    redraw();
  };

  const takeDraft = () => {
    const library = libraryRef.current;
    const current = popupRef.current;
    const container = containerRef.current;
    if (!library || !container || current?.kind !== 'draft') return undefined;
    // The user may have moved the ends of the selection (the handles on a phone) since it opened.
    const draft = library.draftOf(current.draft.id) ?? current.draft;
    popupRef.current = null;
    setPopupState(null);
    draftIdRef.current = draft.id;
    return draft;
  };

  const commit = (draft: Draft, comment: string, now: string): Annotation => {
    const annotation: Annotation = { ...draft, comment, createdAt: now, updatedAt: now };
    const library = libraryRef.current;
    draftIdRef.current = undefined;
    popupRef.current = null;
    setPopupState(null);
    annotationsRef.current = [...annotationsRef.current, annotation];
    if (library) {
      library.put(annotation);
      library.cancelSelected();
      redraw();
    }
    return annotation;
  };

  const drop = (draft: Draft) => {
    const library = libraryRef.current;
    if (draftIdRef.current === draft.id) draftIdRef.current = undefined;
    if (!library) return;
    library.remove(draft.id);
    library.cancelSelected();
  };

  const remove = (id: string) => {
    const library = libraryRef.current;
    annotationsRef.current = annotationsRef.current.filter((held) => held.id !== id);
    if (popupRef.current?.kind === 'view' && popupRef.current.id === id) setPopup(null);
    if (!library) return;
    library.remove(id);
    library.cancelSelected();
  };

  const jumpTo = (id: string) => {
    const library = libraryRef.current;
    if (!library) return;
    clearTimeout(focusRef.current?.timer);
    focusRef.current = {
      id,
      timer: setTimeout(() => {
        focusRef.current = undefined;
        redraw();
      }, FOCUS_MS),
    };
    redraw();
    library.scrollIntoView(id);
  };

  return { containerRef, popup, dismiss, takeDraft, commit, drop, remove, jumpTo };
}
