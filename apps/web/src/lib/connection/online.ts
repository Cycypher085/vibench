import type { VersionGate } from './version-gate.ts';

/**
 * What the query library takes for being online (its onlineManager): the browser online, and the
 * versions not found to differ or to be unreadable. While they are, reads pause with what they
 * hold instead of failing, so the page and the drafts on it stay as they are under the notice; they
 * go on once the versions are equal again. Returns the function that stops listening.
 */
export function onlineWhileVersionsAllow(
  gate: Pick<VersionGate, 'state' | 'watch'>,
  setOnline: (online: boolean) => void,
  browser: EventTarget = window,
): () => void {
  let connected = true;
  const update = () => {
    const { status } = gate.state;
    setOnline(connected && status !== 'mismatch' && status !== 'unreadable');
  };
  const wentOnline = () => {
    connected = true;
    update();
  };
  const wentOffline = () => {
    connected = false;
    update();
  };
  browser.addEventListener('online', wentOnline);
  browser.addEventListener('offline', wentOffline);
  const unwatch = gate.watch(update);
  return () => {
    browser.removeEventListener('online', wentOnline);
    browser.removeEventListener('offline', wentOffline);
    unwatch();
  };
}
