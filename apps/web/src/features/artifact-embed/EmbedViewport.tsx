import { cn } from 'cn';
import { Minus, MoveHorizontal, Plus } from 'lucide-react';
import { type PointerEvent, type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import {
  clampView,
  type EmbedGeometry,
  type EmbedView,
  pan,
  wheelView,
  zoomRange,
  zoomStep,
} from '@/lib/embed-viewport.ts';
import { EmbedBox, EmbedFrame, EmbedStage, EmbedTool, OpenTool } from './frame.tsx';

/** A scale within a rounding error of a limit counts as at it. */
const AT = 1e-6;

/**
 * An embedded preview on a desktop (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md
 * 「桌面上的操作」, after the prototype's app/interact.js): the content (`children`: a page's frame
 * or an image, taking no pointer) under a transparent layer that takes every pointer event, so the
 * page cannot be pressed and a drag selects none of the plan's text. Fit to the box's width to
 * begin with. Not worked in, the wheel scrolls the plan. A press on the layer starts working in it
 * (the rim says so) and a drag: then the wheel zooms about the pointer (a trackpad's pinch too) and
 * pans sideways, a drag pans; Esc or a press outside the card ends it. The buttons at the corner
 * work either way: −, + (which also start working in it: the wheel is the next thing to reach for),
 * 适应宽度, 放大查看. A double click opens the viewer too. A touch (a laptop with a touch screen)
 * never starts working in it: a tap opens the viewer, and a swipe scrolls the plan. Every number
 * comes from lib/embed-viewport.ts; nothing of the view is kept once the plan is closed. `note` is a
 * line of the caller's under the box.
 */
export function EmbedViewport({
  ref,
  boxRef,
  geometry,
  name,
  head,
  cover,
  note,
  onOpen,
  children,
  ...marks
}: {
  ref: Ref<HTMLDivElement>;
  /** The box, which whoever gives `geometry` measures. */
  boxRef: Ref<HTMLDivElement>;
  geometry: EmbedGeometry;
  /** The file's name, for the buttons. */
  name: string;
  head: ReactNode;
  /** Laid over the content, under the layer (the placeholder while it loads). */
  cover?: ReactNode;
  /** A line under the box, about what it shows. */
  note?: ReactNode;
  onOpen: () => void;
  children: ReactNode;
} & { [mark: `data-${string}`]: string | undefined }) {
  /** undefined: never touched, or fit again; it then follows the box and the content as they change size. */
  const [view, setView] = useState<EmbedView>();
  const [active, setActive] = useState(false);
  const [dragging, setDragging] = useState(false);
  const layer = useRef<HTMLDivElement>(null);
  /** What the listeners that outlive a render read. */
  const live = useRef({ geometry, active });
  live.current = { geometry, active };
  /** The drag under way: its pointer, where it was pressed, and the view then. */
  const drag = useRef<{ id: number; x: number; y: number; from: EmbedView }>(undefined);
  /** The last press was a touch: its click opens the viewer. */
  const touched = useRef(false);
  const shown = clampView(view, geometry);
  const range = zoomRange(geometry);

  // React's onWheel is passive: the plan would scroll under a zoom.
  useEffect(() => {
    const element = layer.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!live.current.active) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const point = { x: event.clientX - box.left, y: event.clientY - box.top };
      const wheel = { deltaX: event.deltaX, deltaY: event.deltaY, deltaMode: event.deltaMode, ctrlKey: event.ctrlKey };
      setView((held) => wheelView(held, wheel, point, live.current.geometry));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActive(false);
    };
    const onPress = (event: globalThis.PointerEvent) => {
      const card = layer.current?.closest('[data-embed-frame]');
      if (!(event.target instanceof Node && card?.contains(event.target))) setActive(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress, true);
    };
  }, [active]);

  const press = (event: PointerEvent<HTMLDivElement>) => {
    touched.current = event.pointerType === 'touch';
    if (event.button !== 0 || touched.current) return;
    // No text selected by the drag, no focus taken from where it is.
    event.preventDefault();
    setActive(true);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from: shown };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held || event.pointerId !== held.id) return;
    const dx = event.clientX - held.x;
    const dy = event.clientY - held.y;
    // A press that did not move leaves a view never touched as it is.
    if (dx !== 0 || dy !== 0) setView(pan(held.from, dx, dy, geometry));
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = undefined;
    setDragging(false);
  };
  const zoom = (direction: 'in' | 'out') => {
    setView((held) => zoomStep(held, direction, live.current.geometry));
    setActive(true);
  };

  const tools = (
    <>
      <EmbedTool label="缩小" disabled={shown.s <= range.min + AT} onClick={() => zoom('out')}>
        <Minus />
      </EmbedTool>
      <span data-embed-percent className="w-10 text-center font-mono text-xs text-muted-foreground tabular">
        {Math.round(shown.s * 100)}%
      </span>
      <EmbedTool label="放大" disabled={shown.s >= range.max - AT} onClick={() => zoom('in')}>
        <Plus />
      </EmbedTool>
      <EmbedTool label="适应宽度" disabled={view === undefined} onClick={() => setView(undefined)}>
        <MoveHorizontal />
      </EmbedTool>
      <OpenTool name={name} onOpen={onOpen} />
    </>
  );
  return (
    <EmbedFrame {...marks} ref={ref} role="group" aria-label={`${name} 的预览`} head={head} tools={tools} active={active}>
      <EmbedBox ref={boxRef} height={geometry.box.h}>
        <EmbedStage view={shown}>{children}</EmbedStage>
        {cover}
        <div
          ref={layer}
          data-embed-layer
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          onClick={() => touched.current && onOpen()}
          onDoubleClick={onOpen}
          className={cn('absolute inset-0', dragging ? 'cursor-grabbing' : active ? 'cursor-grab' : 'cursor-pointer')}
        />
      </EmbedBox>
      {note}
    </EmbedFrame>
  );
}
