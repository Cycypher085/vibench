import type { ReactNode } from 'react';
import { useWorkPageColor } from '@/app/theme.tsx';
import { useKeyboardInset } from '@/components/use-keyboard-inset.ts';
import { useMediaQuery } from '@/components/use-media-query.ts';

export function usePhone() {
  return !useMediaQuery('(min-width: 768px)');
}

/** Keep the same ground and available height while either the code or the data is loading. */
export function CoordinatorFrame({ children }: { children: ReactNode }) {
  useWorkPageColor();
  const inset = useKeyboardInset();
  return (
    <div
      data-tall-headers=""
      className="flex flex-col bg-white dark:bg-[#1b1b1b]"
      style={{ height: `calc(100dvh - var(--top-banners-height, 0px) - ${inset}px)` }}
    >
      <div className="min-h-0 flex-1 overflow-x-auto max-md:overflow-hidden">{children}</div>
    </div>
  );
}
