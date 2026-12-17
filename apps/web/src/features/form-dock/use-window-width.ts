import { useSyncExternalStore } from 'react';
const watch = (listener: () => void) => {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
};
export const useWindowWidth = () => useSyncExternalStore(watch, () => window.innerWidth);
