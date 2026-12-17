import { useLayoutEffect, useState } from 'react';

/** How wide the element is, followed as it changes: undefined until it is laid out. */
export function useWidth(element: HTMLElement | null) {
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    if (!element) return;
    // Measured before the first paint, so what goes by it is not seen one way and then the other.
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
}
