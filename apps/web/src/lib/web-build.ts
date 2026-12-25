// Which build of the web this page is (kb/plans/2026-10-29-hosted-pwa-relay/relay-service.md「托管 Web 构建与发布交接」):
// the Mac's own (local) or app.vibench.dev's (hosted), with the build id the release gave it. Put in
// by vite.config.ts at build time (build/web-build.ts); Storybook and the tests, which do not build
// with that config, are the local page of a development build.

type WebMode = 'local' | 'hosted';

export interface WebBuild {
  mode: WebMode;
  /** The release's git SHA, or dev: the same public build id the server says in its versions. */
  build: string;
  /** The hosted page's own address and the relay it connects to; null for the local page. */
  origin: string | null;
  relayUrl: string | null;
  /** Optional browser transport for this exact relay. Not a direct host address. */
  relayGateway?: string;
  appName?: string;
  /**
   * The site the hosted page runs HTML artifacts on (lib/page-sandbox.ts); null for the local page,
   * and for a hosted build not given one, which shows them in a frame that runs nothing.
   */
  sandboxOrigin: string | null;
  /**
   * The shapes of a host's direct address this build takes (VIBENCH_DIRECT_ORIGINS, as in its CSP's
   * connect-src; lib/tunnel/path.ts checks the host's address against them); empty for the local page.
   */
  directOrigins: readonly string[];
}

declare const __VIBENCH_WEB__: WebBuild | undefined;

export const WEB_BUILD: WebBuild =
  typeof __VIBENCH_WEB__ === 'undefined'
    ? { mode: 'local', build: 'dev', origin: null, relayUrl: null, sandboxOrigin: null, directOrigins: [] }
    : __VIBENCH_WEB__;

/** A build id as shown: a whole git SHA by its first 12 characters, anything else as it is. */
export function shortBuild(build: string): string {
  return /^[0-9a-f]{40}$/.test(build) ? build.slice(0, 12) : build;
}
