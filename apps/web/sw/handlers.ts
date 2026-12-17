import { clickEntry, type NoticeMessage } from '../src/lib/notice-intent.ts';
import { type NoticeDisplay, type NoticeOwner, pushDisplay } from '../src/lib/push-notice.ts';

// The service worker's work, apart from the events (sw.ts wires them; the tests call these directly):
// turning a push into a notification, and a click on one into the page it is about
// (kb/plans/2026-10-29-hosted-pwa-relay/hosted-push.md「SW、点击与多标签」). Both read whose notifications this
// page shows (`owner`: a hosted page's public record in IndexedDB, the local page's fixed) at the
// moment they run; one that cannot be read is never taken to mean the notification is this page's.

export const ICON = '/icons/icon-192.png';

/** What a push brought (PushMessageData), or null for a push without data. */
export interface PushData {
  text(): string;
}

/** Where the notification is shown (the service worker's registration). */
export interface NotificationShower {
  showNotification(title: string, options: NotificationOptions): Promise<void>;
}

/** Whose notifications this page shows now; may reject when IndexedDB cannot be read. */
export type OwnerReader = () => Promise<NoticeOwner | null>;

/** Shows the push as a notification. Every push shows one, even one that cannot be read. */
export async function onPush(
  data: PushData | null,
  registration: NotificationShower,
  owner: OwnerReader,
  now: number = Date.now(),
): Promise<void> {
  const shown = pushDisplay(readText(data), await owner().catch(() => null), now);
  await registration.showNotification(shown.title, options(shown));
}

function readText(data: PushData | null): string | null {
  if (!data) return null;
  try {
    return data.text();
  } catch {
    return null;
  }
}

function options(shown: NoticeDisplay): NotificationOptions & { renotify?: boolean } {
  return {
    body: shown.body,
    ...(shown.tag === undefined ? {} : { tag: shown.tag, ...(shown.renotify ? { renotify: true } : {}) }),
    icon: ICON,
    data: shown.data,
  };
}

/** The notification clicked (only what the handler reads). */
export interface NotificationTarget {
  data: unknown;
  close(): void;
}

interface WindowClient {
  url: string;
  focus(): Promise<WindowClient>;
  postMessage(message: unknown): void;
}

/** The service worker's clients (only what the handler uses). */
export interface WindowClients {
  matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly WindowClient[]>;
  openWindow(url: string): Promise<unknown>;
}

/**
 * Opens what the notification is about, decided against the owner read now (lib/notice-intent.ts's
 * clickEntry): in a window of this origin that is already open (the page checks the entry and its
 * pairing again and goes there with its router, then the window is focused), or a new one at the entry.
 */
export async function onNotificationClick(
  notification: NotificationTarget,
  clients: WindowClients,
  owner: OwnerReader,
  origin: string,
): Promise<void> {
  notification.close();
  const current = await owner().catch(() => null);
  const entry = clickEntry(notification.data, current);
  const open = (await clients.matchAll({ type: 'window', includeUncontrolled: true })).find(
    (client) => URL.parse(client.url)?.origin === origin,
  );
  if (!open) {
    await clients.openWindow(entry);
    return;
  }
  // The page is told first: should the browser refuse the focus, it has still gone there.
  const message: NoticeMessage = { type: 'vibench:notice', entry, generation: current?.generation ?? null };
  open.postMessage(message);
  await open.focus();
}
