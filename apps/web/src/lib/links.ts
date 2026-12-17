// The address of a link in markdown the agent wrote. One with a scheme (https:, mailto:) is an
// address the browser opens; one inside the page (#…) stays on it. Anything else is a path, written
// for the repository the text came from: the browser would resolve it against the page it is shown
// on, which is nowhere in Vibench (kb/plans/2026-11-14-plan-artifact-links/artifact-links.md).

/** What a link that is a path says on hover or a press, wherever markdown is shown. */
export const LOCAL_LINK_HINT = '相对路径的链接，Vibench 打不开';

/**
 * Whether a link's address is a path rather than an address: no scheme, not `//host/…`, not `#…`.
 * The empty one too: react-markdown empties an address whose scheme it does not let through (file:).
 */
export function isLocalHref(href: string): boolean {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href);
}
