import { useEffect, useState } from 'react';

/**
 * How much of the bottom of the layout viewport the on-screen keyboard covers, in pixels. Safari
 * on iOS does not shrink the layout viewport when the keyboard opens, so something fixed to the
 * bottom would sit behind it; lifting it by this much keeps it in view. 0 without a keyboard, and
 * wherever the browser has no visualViewport.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const follow = () => setInset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    follow();
    viewport.addEventListener('resize', follow);
    viewport.addEventListener('scroll', follow);
    return () => {
      viewport.removeEventListener('resize', follow);
      viewport.removeEventListener('scroll', follow);
    };
  }, []);
  return inset;
}
