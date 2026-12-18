import { holdsBack, type VersionRecord } from '../src/lib/connection/version-hold.ts';
import type { VersionPair } from '../src/lib/connection/versions.ts';
import { NOT_IN_SHELL, SHELL_CACHE_PREFIX, SHELL_TURN, type ShellManifest } from '../src/lib/shell-protocol.ts';

// The hosted page's offline shell (kb/plans/2026-11-05-hosted-offline-shell.md): the service worker
// keeps every page file of its build (the manifest vite.config.ts hands it), each checked against its
// SHA-256, in a cache named for the build, and answers the page from it, so that opening the app waits
// for no download. Installing keeps all of them or none: index.html goes in last, so a cache holds its
// whole build once it has index.html. One without it is part of an install, maybe of one the browser
// ended with no chance to clean up (kb/reviews/2026-11-06-hosted-offline-shell-review.md). Kept whole
// is not the same as served: when its worker takes over, a build's cache records the turn it did
// (SHELL_TURN), and the build before is the other one that took over last, not the cache made last. A
// release rolled back takes over again with a cache made long ago, and a build installed whole may be
// ended before it takes over; neither stands in for the build whose pages are open. A navigation is
// answered with the kept index.html without trying the network first; a file is looked for in this
// build's cache, then in the builds before it that are still kept, the latest first (a page of the build
// before, taken over by this worker, still loads its own chunks), then on the network. Only this build
// and the one before are kept. Without a manifest (the local page, development) it does nothing.

/** Goes into a build's cache after every other file (every hosted build has it): a cache that has it holds the whole build. */
const WHOLE = 'index.html';

/** Cache Storage, as much of it as the shell uses. */
export interface ShellCacheStorage {
  open(name: string): Promise<{ put(url: string, response: Response): Promise<void> }>;
  /** In the order the caches were made. */
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
  match(url: string, options?: { cacheName?: string }): Promise<Response | undefined>;
}

/** A request as the fetch event has it (only what the shell reads). */
export interface ShellRequest {
  url: string;
  method: string;
  mode: string;
}

export interface ShellDeps {
  caches: ShellCacheStorage;
  fetch: (request: string | ShellRequest, init?: { signal?: AbortSignal }) => Promise<Response>;
  /** The site's origin (the worker's own). */
  origin: string;
}

/** Paths the static site never answers with the page (deploy/hosted's PRIVATE_PATHS): the downloads' and a Mac host's. */
const NOT_A_PAGE = /^\/(api|dispatcher|agent|cli|__download)(\/|$)/;

export class OfflineShell {
  private readonly manifest: ShellManifest;
  private readonly deps: ShellDeps;

  constructor(manifest: ShellManifest, deps: ShellDeps) {
    this.manifest = manifest;
    this.deps = deps;
  }

  /** There is something to keep: the hosted build's worker. */
  get enabled(): boolean {
    return this.manifest.cache !== '';
  }

  /**
   * Keeps every file of the manifest, or rejects and leaves no cache of this build behind: one that
   * cannot be fetched or is not the manifest's (a release under way mixed in the next one's) fails it,
   * and the rest are let go. A cache of this build kept whole already (a release rolled back to a build
   * still kept) stays as it is: it holds the same files, and a page may be using them.
   */
  async install(update?: {
    active: boolean;
    mine: VersionPair;
    read: () => Promise<VersionRecord | undefined>;
    now: () => number;
  }): Promise<void> {
    if (!this.enabled) return;
    if (update?.active && holdsBack(await update.read(), update.mine, update.now())) {
      throw new Error('waiting for host upgrade');
    }
    const { caches } = this.deps;
    const name = this.manifest.cache;
    if (await this.isWhole(name)) return;
    // A try cut short before (iOS may end an installing worker) may have left part of it.
    await caches.delete(name);
    const cache = await caches.open(name);
    const stop = new AbortController();
    let page: Response | undefined;
    const kept = Object.entries(this.manifest.files).map(([path, digest]) =>
      this.download(path, digest, stop.signal)
        .then(async (response) => {
          if (path === WHOLE) page = response;
          else await cache.put(this.url(path), response);
        })
        .catch((error: unknown) => {
          stop.abort();
          throw error;
        }),
    );
    const failed = (await Promise.allSettled(kept)).find((result) => result.status === 'rejected');
    if (failed) {
      await caches.delete(name);
      throw failed.reason;
    }
    if (page) await cache.put(this.url(WHOLE), page);
  }

  /** The file as the manifest has it, fetched and checked against its SHA-256. */
  private async download(path: string, digest: string, signal: AbortSignal): Promise<Response> {
    const response = await this.deps.fetch(this.url(path), { signal });
    if (!response.ok) throw new Error(`/${path}: ${response.status}`);
    const body = await response.arrayBuffer();
    if ((await sha256(body)) !== digest) throw new Error(`/${path} is not this build's`);
    // A new answer: one the site redirected to could not answer a navigation.
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  }

  /**
   * The worker takes over (activate): this build's cache records the turn it did, after every build's
   * kept, and the caches not needed any more are dropped.
   */
  async takeOver(): Promise<void> {
    if (!this.enabled) return;
    const name = this.manifest.cache;
    const turns = await this.turns();
    // Gone meanwhile (the site's storage cleared): it is not made anew without its files.
    if (await this.isWhole(name)) {
      const turn = Math.max(0, ...turns.values()) + 1;
      await (await this.deps.caches.open(name)).put(this.url(SHELL_TURN), new Response(String(turn)));
    }
    await this.prune(turns);
  }

  /**
   * Drops the shell caches but this build's, the build before's (the other one that took over last) and
   * the newest of all if it never took over: a newer build's install may be under way. Installs come one
   * at a time, so any other cache is one cut short, one installed but ended before it took over, or an
   * older build's.
   */
  private async prune(turns: Map<string, number>): Promise<void> {
    const { caches } = this.deps;
    const shells = await this.shells();
    const newest = shells.at(-1);
    const keep = [this.manifest.cache, latestFirst(turns, this.manifest.cache)[0]];
    if (newest !== undefined && !turns.has(newest)) keep.push(newest);
    await Promise.all(shells.filter((each) => !keep.includes(each)).map((each) => caches.delete(each)));
  }

  /** The shell caches, in the order they were made. */
  private async shells(): Promise<string[]> {
    return (await this.deps.caches.keys()).filter((name) => name.startsWith(SHELL_CACHE_PREFIX));
  }

  /** The turn each shell cache's worker took over in; a cache never taken over has none. */
  private async turns(): Promise<Map<string, number>> {
    const { caches } = this.deps;
    const names = await this.shells();
    const marks = await Promise.all(names.map((cacheName) => caches.match(this.url(SHELL_TURN), { cacheName })));
    const turns = new Map<string, number>();
    for (const [at, mark] of marks.entries()) if (mark) turns.set(names[at]!, Number(await mark.text()));
    return turns;
  }

  private async isWhole(name: string): Promise<boolean> {
    return (await this.deps.caches.match(this.url(WHOLE), { cacheName: name })) !== undefined;
  }

  /** The answer to a request the shell takes, or undefined for one it leaves to the network as it is. */
  respond(request: ShellRequest): Promise<Response> | undefined {
    if (!this.enabled || request.method !== 'GET') return undefined;
    const url = new URL(request.url);
    if (url.origin !== this.deps.origin) return undefined;
    const path = url.pathname.slice(1);
    if (path in this.manifest.files || url.pathname.startsWith('/assets/'))
      return this.file(request, url.origin + url.pathname);
    if (request.mode !== 'navigate' || NOT_A_PAGE.test(url.pathname) || NOT_IN_SHELL.includes(path)) return undefined;
    return this.page(request);
  }

  /** Any other path of the site is the page: its kept index.html, or the network's when it is gone. */
  private async page(request: ShellRequest): Promise<Response> {
    const kept = await this.deps.caches.match(this.url('index.html'), { cacheName: this.manifest.cache });
    return kept ?? this.deps.fetch(request);
  }

  private async file(request: ShellRequest, url: string): Promise<Response> {
    const { caches } = this.deps;
    const own = await caches.match(url, { cacheName: this.manifest.cache });
    if (own) return own;
    for (const cacheName of latestFirst(await this.turns(), this.manifest.cache)) {
      const kept = await caches.match(url, { cacheName });
      if (kept) return kept;
    }
    return this.deps.fetch(request);
  }

  private url(path: string): string {
    return `${this.deps.origin}/${path}`;
  }
}

/** The builds that took over but `own`, the latest first. */
function latestFirst(turns: Map<string, number>, own: string): string[] {
  return [...turns]
    .filter(([name]) => name !== own)
    .toSorted(([, a], [, b]) => b - a)
    .map(([name]) => name);
}

async function sha256(body: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
