import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Item } from '@/lib/api/types.ts';

/** A long strip only sticks if it leaves at least three quarters of the register for reading. */
export function useStepStrip(open: boolean, items: Item[], point: (i: number) => void, pick: (i: number) => void) {
  const strip = useRef<HTMLLIElement>(null);
  const [visible, setVisible] = useState<Set<number>>(() => new Set());
  const [sticky, setSticky] = useState(false);
  const ids = items.map((item) => item.id).join(',');
  useLayoutEffect(() => {
    const bar = strip.current;
    const root = bar?.closest<HTMLElement>('[data-session-log]');
    if (!bar || !root || !open) return;
    let observer: IntersectionObserver;
    const observe = () => {
      observer?.disconnect();
      const sticks = bar.offsetHeight <= root.clientHeight / 4;
      setSticky(sticks);
      const seen = new Set<number>();
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const id = Number((entry.target as HTMLElement).dataset.itemId);
            if (entry.isIntersecting && entry.intersectionRect.height > 0) seen.add(id);
            else seen.delete(id);
          }
          setVisible(new Set(seen));
        },
        { root, rootMargin: sticks ? `-${bar.offsetHeight}px 0px 0px` : '0px' },
      );
      const targets = new Set(ids.split(','));
      for (const row of bar.parentElement!.querySelectorAll<HTMLElement>('li[data-item-id]'))
        if (targets.has(row.dataset.itemId!)) observer.observe(row);
    };
    observe();
    const resize = new ResizeObserver(observe);
    resize.observe(root);
    resize.observe(bar);
    return () => {
      observer.disconnect();
      resize.disconnect();
    };
  }, [open, ids]);
  const callbacks = useRef({ point, pick });
  useLayoutEffect(() => {
    callbacks.current = { point, pick };
  });
  useEffect(() => {
    const toolbar = strip.current?.querySelector<HTMLElement>('[role="toolbar"]');
    if (!toolbar) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: Touch | undefined;
    let index: number | undefined;
    let sliding = false;
    const stop = () => {
      clearTimeout(timer);
      start = undefined;
      sliding = false;
      index = undefined;
    };
    const select = (touch: Touch) => {
      const tick = document.elementFromPoint(touch.clientX, touch.clientY)?.closest<HTMLElement>('[data-index]');
      if (tick && toolbar.contains(tick)) {
        index = Number(tick.dataset.index);
        callbacks.current.point(index);
      }
    };
    const down = (event: TouchEvent) => {
      stop();
      if (event.touches.length !== 1) return;
      start = event.touches[0];
      timer = setTimeout(() => {
        if (start) {
          sliding = true;
          select(start);
        }
      }, 300);
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || !start || event.touches.length !== 1) return stop();
      if (!sliding) {
        if (Math.hypot(touch.clientX - start.clientX, touch.clientY - start.clientY) > 6) stop();
        return;
      }
      if (event.cancelable) event.preventDefault();
      select(touch);
    };
    const up = (event: TouchEvent) => {
      if (sliding && index !== undefined) {
        event.preventDefault();
        callbacks.current.pick(index);
      }
      stop();
    };
    toolbar.addEventListener('touchstart', down, { passive: true });
    toolbar.addEventListener('touchmove', move, { passive: false });
    toolbar.addEventListener('touchend', up, { passive: false });
    toolbar.addEventListener('touchcancel', stop);
    return () => {
      stop();
      toolbar.removeEventListener('touchstart', down);
      toolbar.removeEventListener('touchmove', move);
      toolbar.removeEventListener('touchend', up);
      toolbar.removeEventListener('touchcancel', stop);
    };
  }, []);
  return { strip, visible: open ? visible : new Set<number>(), sticky: open && sticky };
}
