import { type ReactNode, useLayoutEffect, useRef } from 'react';

/**
 * The notices across the top of a page (the versions, Claude's protection), held there while it
 * scrolls. Pages that fill the window and the sticky top bar leave room for them through
 * `--top-banners-height`.
 */
export function TopBanners({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const update = () =>
      document.documentElement.style.setProperty('--top-banners-height', `${ref.current?.getBoundingClientRect().height ?? 0}px`);
    const observer = new ResizeObserver(update);
    if (ref.current) observer.observe(ref.current);
    update();
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--top-banners-height');
    };
  }, []);
  return (
    <div ref={ref} className="sticky top-0 z-40 shrink-0">
      {children}
    </div>
  );
}
