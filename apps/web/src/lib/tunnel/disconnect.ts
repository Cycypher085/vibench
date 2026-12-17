import type { PairingStore } from './store.ts';

// 断开这台主机 (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md「断开与多标签一致性」, PRD 功能 5). The order:
// no new business for the host; this device's push subscription found and removed on the host, as
// far as three seconds allow, while the browser drops it too; the host asked to end this device's
// login, as far as three more seconds allow (security review 10: a copy of it taken earlier would
// work until it expires otherwise), after the notifications, whose removal needs that login;
// IndexedDB forgets the pairing and its login (the generation moves on, the other tabs are told and
// clear the same, without asking the host again); what the page holds of the host goes. Offline,
// everything here is cleared all the same and the host's side stays unknown.
//
// A mark in localStorage says a disconnect is under way until IndexedDB has forgotten the pairing:
// if that write is refused the page does not call it done, and a page opened later finishes it
// before it would use the pairing (finishPendingDisconnect).
//
// The host removing this device's notifications and the browser dropping its subscription are two
// results, said apart (kb/plans/2026-10-29-hosted-pwa-relay/hosted-push.md「开启、断开与主屏幕」). A browser that
// did not drop it leaves a second mark, without any secret: the account page tries again later
// (and so does turning notifications on for the next host). IndexedDB's notice record is cleared
// with the pairing, so the service worker no longer shows this host's business either way.

export const PENDING_DISCONNECT = 'vibench-hosted-disconnect';
/** The browser may still hold the subscription for the host before: drop it when the account page opens. */
export const PUSH_CLEANUP = 'vibench-push-cleanup';
const REMOTE_MS = 3000;

export interface DisconnectSteps {
  /** No new business for this host: the push channel, queries and downloads stop. */
  freeze(): void;
  /** This browser's push subscription's id in the host's list, or null when it has none there. */
  subscriptionId(): Promise<string | null>;
  removeSubscription(id: string): Promise<void>;
  /** The browser drops its subscription. */
  unsubscribe(): Promise<void>;
  /** The host asked to end this device's login (the connection's logout): whether it did, never heard, or no answer. */
  endLogin(): Promise<'ended' | 'not_sent' | 'unknown'>;
  /** IndexedDB forgets the pairing and its login, and the other tabs are told. */
  forget(): Promise<void>;
  /** The pairing could not be forgotten: the connection stops all the same, and says so. */
  halt(): void;
  /** What the page holds of the host: queries, drafts, the address. */
  clear(): void;
  /** Where the mark is kept; undefined when the page has no localStorage. */
  marks: Storage | undefined;
}

export type DisconnectResult =
  /**
   * remote: whether the host removed this device's notifications, had none, or could not be reached;
   * browser: whether this browser dropped its subscription, refused to, or did not say in time;
   * login: whether the host ended this device's login, never heard (it stays valid there until it
   * expires), or did not say in time.
   */
  | {
      status: 'done';
      remote: 'removed' | 'none' | 'unknown';
      browser: 'unsubscribed' | 'failed' | 'unknown';
      login: 'ended' | 'not_sent' | 'unknown';
    }
  /** IndexedDB kept the pairing: not disconnected; the page was cleared and the connection stopped. */
  | { status: 'storage_failed' };

export async function disconnectHost(steps: DisconnectSteps): Promise<DisconnectResult> {
  mark(steps.marks, PENDING_DISCONNECT, true);
  steps.freeze();
  const { remote, browser } = await within(REMOTE_MS, notifications(steps), {
    remote: 'unknown' as const,
    browser: 'unknown' as const,
  });
  if (browser !== 'unsubscribed') mark(steps.marks, PUSH_CLEANUP, true);
  const login = await within(
    REMOTE_MS,
    steps.endLogin().catch(() => 'unknown' as const),
    'unknown' as const,
  );
  try {
    await steps.forget();
  } catch {
    steps.halt();
    steps.clear();
    return { status: 'storage_failed' };
  }
  steps.clear();
  mark(steps.marks, PENDING_DISCONNECT, false);
  return { status: 'done', remote, browser, login };
}

/** This device's notifications: removed on the host (when it has them) while the browser unsubscribes. */
async function notifications(steps: DisconnectSteps): Promise<{
  remote: 'removed' | 'none' | 'unknown';
  browser: 'unsubscribed' | 'failed';
}> {
  // Found first: finding it reads the browser's subscription, which unsubscribing drops.
  const id = await steps.subscriptionId().catch(() => undefined);
  const [remote, browser] = await Promise.all([
    id
      ? steps.removeSubscription(id).then(
          () => 'removed' as const,
          () => 'unknown' as const,
        )
      : Promise.resolve(id === null ? ('none' as const) : ('unknown' as const)),
    steps.unsubscribe().then(
      () => 'unsubscribed' as const,
      () => 'failed' as const,
    ),
  ]);
  return { remote, browser };
}

/** Whether a disconnect left the browser's subscription for the host before (PUSH_CLEANUP). */
export function pushCleanupPending(marks: Storage | undefined): boolean {
  return pending(marks, PUSH_CLEANUP);
}

/** The browser no longer holds the subscription for the host before. */
export function pushCleaned(marks: Storage | undefined): void {
  mark(marks, PUSH_CLEANUP, false);
}

/**
 * A page opened while a disconnect was under way: the pairing is forgotten first. `failed`: it still
 * cannot be, and the pairing must not be used.
 */
export async function finishPendingDisconnect(
  store: PairingStore,
  marks: Storage | undefined,
): Promise<'none' | 'finished' | 'failed'> {
  if (!pending(marks, PENDING_DISCONNECT)) return 'none';
  try {
    await store.disconnect();
  } catch {
    return 'failed';
  }
  mark(marks, PENDING_DISCONNECT, false);
  return 'finished';
}

function pending(marks: Storage | undefined, key: string): boolean {
  try {
    return marks !== undefined && marks.getItem(key) !== null;
  } catch {
    return false;
  }
}

function mark(marks: Storage | undefined, key: string, on: boolean): void {
  try {
    if (on) marks?.setItem(key, '1');
    else marks?.removeItem(key);
  } catch {
    // Without localStorage a refused clearing cannot be remembered past this page.
  }
}

function within<T, F>(ms: number, work: Promise<T>, fallback: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<F>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
