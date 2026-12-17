import type { ShellDevice } from '@/lib/hosted-shell.ts';

// What the hosted shell reads of the browser it runs in.

/** Opened from the home screen: display-mode standalone, or iOS's own navigator.standalone. */
export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function readShellDevice(): ShellDevice {
  return { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, standalone: isStandalone() };
}
