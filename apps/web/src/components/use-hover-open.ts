import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';

/**
 * A popover a mouse opens by resting on its trigger and closes by leaving trigger and content; a
 * click (a tap on a phone) opens it and keeps it open, a second click, a click outside or Esc closes
 * it. Only a mouse hovers: touch and pen go by the click alone. Spread `trigger` on the
 * PopoverTrigger and `content` on the PopoverContent, pass `open` and `onOpenChange` to the Popover.
 *
 * Opened by hovering it gives no focus back on closing: the mouse only passed by, and the focus may
 * be in a field the user is typing in (`content.onCloseAutoFocus`). Kept open by a click it does.
 */
export function useHoverOpen({ openDelay = 250, closeDelay = 200 }: { openDelay?: number; closeDelay?: number } = {}) {
  const [mode, setMode] = useState<'closed' | 'hover' | 'kept'>('closed');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // How it was opened last: by the time the content asks where the focus goes, it is closed already.
  const opened = useRef<'hover' | 'kept'>('kept');
  const show = (how: 'hover' | 'kept') => {
    opened.current = how;
    setMode(how);
  };
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);

  const enter = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    cancel();
    if (mode === 'closed') timer.current = setTimeout(() => show('hover'), openDelay);
  };
  const leave = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    cancel();
    if (mode !== 'kept') timer.current = setTimeout(() => setMode('closed'), closeDelay);
  };

  return {
    open: mode !== 'closed',
    /** A click outside or Esc: closed, however it was opened. */
    onOpenChange: (open: boolean) => {
      cancel();
      if (open) show('kept');
      else setMode('closed');
    },
    trigger: {
      // Instead of the trigger's own toggle: a click on a card the mouse opened keeps it rather than closing it.
      onClick: (event: MouseEvent) => {
        event.preventDefault();
        cancel();
        if (mode === 'kept') setMode('closed');
        else show('kept');
      },
      onPointerEnter: enter,
      onPointerLeave: leave,
    },
    content: {
      onPointerEnter: (event: PointerEvent) => {
        if (event.pointerType === 'mouse') cancel();
      },
      onPointerLeave: leave,
      onOpenAutoFocus: (event: Event) => event.preventDefault(),
      onCloseAutoFocus: (event: Event) => {
        if (opened.current === 'hover') event.preventDefault();
      },
    },
  };
}
