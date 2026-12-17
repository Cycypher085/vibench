// The signal colours this browser last applied (kb/plans/2026-11-10-theme-settings/appearance-settings.md
// 决策 5): the CSS app/signal-scheme.ts made from the account's appearance, kept so that the next open
// has the user's colours on its first frame, the login page and the hosted page's pairing and connect
// pages included. One key for every host: a hosted page shows the last host's colours until it reads
// this one's. The storage may be missing or refuse to be read, as for the theme (lib/theme.ts):
// nothing is kept then, and nothing is thrown. index.html repeats applyKeptSignalCss in a few lines of
// its own, run before the first frame: change the key or the style's id there too.

export const SIGNALS_KEY = 'vibench.signals.v1';
/** The <style> the colours are in, put there by the first-frame script or by applySignalCss. */
export const SIGNALS_STYLE_ID = 'vibench-signals';

export type SignalStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The CSS kept last time; '' when none (the default colours) or when the storage cannot be read. */
export function readSignalCss(storage: () => SignalStorage | undefined = browserStorage): string {
  try {
    return storage()?.getItem(SIGNALS_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Keeps `css` for the next open; '' too, so that the default colours replace a scheme kept before. */
export function saveSignalCss(css: string, storage: () => SignalStorage | undefined = browserStorage): void {
  try {
    storage()?.setItem(SIGNALS_KEY, css);
  } catch {
    // Not kept this time: the next open starts in the default colours until it reads the account's.
  }
}

/** Puts `css` on the page: in the <style> the first frame put there, or a new one at the end of <head>. */
export function applySignalCss(css: string, doc: Document = document): void {
  let style = doc.getElementById(SIGNALS_STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = SIGNALS_STYLE_ID;
    doc.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
}

/**
 * Puts the colours kept last time on the page, unless the first-frame script already has. The hosted
 * page's is a file of its own, async: WebKit runs one that came in before its first paint only once the
 * entry has run, and a slow one comes after React has drawn. Its entry calls this before React draws.
 */
export function applyKeptSignalCss(
  storage: () => SignalStorage | undefined = browserStorage,
  doc: Document = document,
): void {
  if (doc.getElementById(SIGNALS_STYLE_ID)) return;
  const css = readSignalCss(storage);
  if (css) applySignalCss(css, doc);
}

/** The browser's localStorage, when the browser lets the page have it. */
function browserStorage(): SignalStorage | undefined {
  return typeof window === 'undefined' ? undefined : window.localStorage;
}
