import type { MouseEvent } from 'react';
import { paths } from '@/app/paths.ts';
import type { MobileTarget } from '@/lib/coordinator-mobile.ts';

// Only same-origin Coordinator routes. "noopener" would return null even on success.
export function openCoordinatorWindow(path: string) {
  const child = window.open(path, '_blank', 'popup');
  if (!child) return false;
  child.opener = null;
  return true;
}

export function middleLink(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 1 || event.defaultPrevented) return;
  const path = event.currentTarget.getAttribute('href');
  if (path && openCoordinatorWindow(path)) event.preventDefault();
}

export function middleButton(id: string, target?: MobileTarget) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (event.button === 1) openCoordinatorWindow(paths.coordinator(id, { target }));
  };
}
