import { CLIENT_VERSIONS } from '../src/lib/connection/versions.ts';
import { LOCAL_OWNER } from '../src/lib/push-notice.ts';
import { isShellAsk, NO_SHELL, SHELL_READY, type ShellManifest, type ShellReady } from '../src/lib/shell-protocol.ts';
import { DOWNLOAD_PATH } from '../src/lib/tunnel/download-protocol.ts';
import { PairingStore } from '../src/lib/tunnel/store.ts';
import { WEB_BUILD } from '../src/lib/web-build.ts';
import { DownloadBroker } from './download.ts';
import { onNotificationClick, onPush, type OwnerReader } from './handlers.ts';
import { OfflineShell } from './shell.ts';

// The service worker, built on its own into dist/sw.js as a classic script (vite.config.ts's
// serviceWorker(), which gives it the page's build). It shows Web Push notifications and opens what
// they are about (kb/plans/2026-10-29-hosted-pwa-relay/hosted-push.md「SW、点击与多标签」), and streams the hosted
// page's downloads (download.ts, kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md「产物读取与下载」).
//
// The hosted build's worker is also the offline shell (shell.ts, kb/plans/2026-11-05-hosted-offline-shell.md):
// it is installed only once every page file of its build is kept, then takes over at once, also the
// pages of the build before, and tells every window which build it serves (SHELL_READY), again to a
// page that asks; the page offers to reload into it. The local page's worker keeps nothing: every
// request but the downloads goes to the network as it is.

declare const self: ServiceWorkerGlobalScope;

/** The page files the build gave this worker to keep; none for the local page and the development server. */
declare const __VIBENCH_SHELL__: ShellManifest | undefined;

const shell = new OfflineShell(typeof __VIBENCH_SHELL__ === 'undefined' ? NO_SHELL : __VIBENCH_SHELL__, {
  caches: self.caches,
  fetch: (request, init) => fetch(request as RequestInfo, init),
  origin: self.location.origin,
});

const ready: ShellReady = { type: SHELL_READY, build: WEB_BUILD.build };

const store = new PairingStore(self.indexedDB);

/**
 * Whose notifications this page shows: a hosted page's public record beside its pairing (never the
 * login), read afresh for every push and click; the local page's are fixed.
 */
const owner: OwnerReader = WEB_BUILD.mode === 'hosted' ? () => store.noticeOwner() : async () => LOCAL_OWNER;

const downloads = new DownloadBroker({
  clients: self.clients,
  generation: () => store.generation(),
});

self.addEventListener('install', (event) => {
  // A shell not kept whole fails the install: the worker before (if any) stays, and the browser tries again later.
  event.waitUntil(
    shell
      .install({
        active: self.registration.active !== null,
        mine: CLIENT_VERSIONS,
        read: store.readVersions,
        now: Date.now,
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await shell.takeOver();
      await self.clients.claim();
      if (!shell.enabled) return;
      for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
        client.postMessage(ready);
    })(),
  );
});

self.addEventListener('push', (event) => {
  event.waitUntil(onPush(event.data, self.registration, owner));
});

self.addEventListener('notificationclick', (event) => {
  event.waitUntil(onNotificationClick(event.notification, self.clients, owner, self.location.origin));
});

self.addEventListener('message', (event) => {
  if (isShellAsk(event.data)) {
    if (shell.enabled) (event.source as Client | null)?.postMessage(ready);
    return;
  }
  const source = event.source as { id?: string } | null;
  downloads.register(event.data, source?.id ? { id: source.id } : null, event.ports[0]);
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith(DOWNLOAD_PATH)) {
    event.respondWith(downloads.respond(url.pathname));
    return;
  }
  const kept = shell.respond(event.request);
  if (kept) event.respondWith(kept);
});
