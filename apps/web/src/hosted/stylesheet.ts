// The hosted page's stylesheet is linked as print so that it does not hold the first paint, and with it
// the loading notice (build/web-build.ts's holdStylesheets). The entry turns it on for the screen once
// it is in, before React draws anything: the app never shows unstyled. One that fails, before the entry
// ran or while it waits, is asked for again until it is in, the loading notice and its 重新加载 shown
// meanwhile: a brief network failure on a first open does not leave the page waiting for good
// (kb/reviews/2026-11-06-hosted-offline-shell-review.md).

/** The attribute the build marks a held stylesheet with. */
export const HELD_STYLESHEET = 'data-vibench-held';

/** How long after each failure a stylesheet is asked for again; after the last, every 4 s. */
const AGAIN_MS = [500, 1000, 2000, 4000];

/** Resolves once every held stylesheet is in and applies to the screen; at once when there is none (development). */
export function releaseStylesheets(): Promise<void> {
  const held = [...document.querySelectorAll<HTMLLinkElement>(`link[rel="stylesheet"][${HELD_STYLESHEET}]`)];
  return Promise.all(held.map(release)).then(() => undefined);
}

/** Resolves once the link's stylesheet is in, a new link in its place asking for it again after each failure. */
async function release(link: HTMLLinkElement): Promise<void> {
  let current = link;
  let isIn = await parsedOutcome(link);
  for (let failures = 0; !isIn; failures++) {
    await sleep(AGAIN_MS[Math.min(failures, AGAIN_MS.length - 1)]!);
    const again = anew(current, failures + 1);
    const settled = outcome(again);
    current.replaceWith(again);
    current = again;
    isIn = await settled;
  }
  current.media = 'all';
}

/**
 * Whether the page's own link comes in or fails. It may have done either before the entry listened,
 * with no event left to hear: the page's load event comes after it either way (it holds the event
 * back while it loads, print or not).
 */
function parsedOutcome(link: HTMLLinkElement): Promise<boolean> {
  if (hasRules(link)) return Promise.resolve(true);
  return new Promise((resolve) => {
    void outcome(link).then(resolve);
    if (document.readyState === 'complete') resolve(hasRules(link));
    else window.addEventListener('load', () => resolve(hasRules(link)), { once: true });
  });
}

/** Whether the link's stylesheet comes in (true) or fails (false), heard from the link's own events. */
function outcome(link: HTMLLinkElement): Promise<boolean> {
  return new Promise((resolve) => {
    link.addEventListener('load', () => resolve(true), { once: true });
    link.addEventListener('error', () => resolve(false), { once: true });
  });
}

/**
 * The link's stylesheet is in: it has rules. One that failed has no sheet (Chromium) or one whose rules
 * cannot be read (WebKit).
 */
function hasRules(link: HTMLLinkElement): boolean {
  try {
    return (link.sheet?.cssRules.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * A link for the failed one's stylesheet at an address of its own: WebKit answers the same address
 * with the failure it keeps. The shell and the static site answer by the path alone.
 */
function anew(failed: HTMLLinkElement, attempt: number): HTMLLinkElement {
  const again = failed.cloneNode() as HTMLLinkElement;
  const url = new URL(failed.href);
  url.searchParams.set('retry', String(attempt));
  again.href = url.href;
  return again;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
