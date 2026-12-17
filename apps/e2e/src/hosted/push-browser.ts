// Web Push in the hosted checks' Chromium, where there is no push service: the page's PushManager
// is replaced by one whose subscription the check holds (a real P-256 key pair, an endpoint the
// Server accepts), and pushes reach the hosted build's own service worker through CDP
// (ServiceWorker.deliverPushMessage), which shows real notifications. A click is a synthetic
// notificationclick on the worker: Chromium only lets a real click open or focus a window, so
// openWindow can be recorded instead and the check opens the entry itself. Everything the worker and
// the page decide (owner, entry, generation, gates) is the build's own code. The worker's own account
// of its pushes is kept beside it (installPushTrace) and said by a wait that times out.
import { createECDH, randomBytes } from 'node:crypto';
import type { BrowserContext, CDPSession, Page, Worker } from 'playwright';
import { waitFor } from '../wait.ts';

/** What this browser holds for the site, as a push service would have given it. */
interface HeldPush {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  /** The VAPID public key (base64url) it was made for. */
  key: string;
}

/** The check's side of one browser context's push subscription. */
export interface BrowserPush {
  /** The subscription now, null when there is none. */
  current(): HeldPush | null;
  /** Every subscribe and unsubscribe the page asked for, in order. */
  readonly calls: string[];
  /** true: the browser keeps its subscription when the page unsubscribes (unsubscribe() resolves false). */
  keepOnUnsubscribe(yes: boolean): void;
}

const BINDING = '__vibenchE2ePush';

/** Replaces PushManager in every page of the context; the subscription lives in this process. */
export async function browserPush(context: BrowserContext): Promise<BrowserPush> {
  let held: HeldPush | null = null;
  let keep = false;
  const calls: string[] = [];
  await context.exposeBinding(
    BINDING,
    (_source, request: { op: 'get' | 'subscribe' | 'unsubscribe'; key?: string; endpoint?: string }) => {
      if (request.op === 'get') return held;
      if (request.op === 'subscribe') {
        calls.push('subscribe');
        // As Chromium: one subscription per registration, and only for the key it was made with.
        if (held && held.key !== request.key)
          throw new Error('InvalidStateError: a subscription with a different applicationServerKey exists');
        if (!held) {
          const ecdh = createECDH('prime256v1');
          ecdh.generateKeys();
          held = {
            endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${randomBytes(12).toString('base64url')}`,
            keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
            key: request.key!,
          };
        }
        return held;
      }
      calls.push(keep ? 'unsubscribe (kept)' : 'unsubscribe');
      if (keep || !held || held.endpoint !== request.endpoint) return false;
      held = null;
      return true;
    },
  );
  await context.addInitScript(installFakePushManager, BINDING);
  return { current: () => held, calls, keepOnUnsubscribe: (yes) => (keep = yes) };
}

/** Runs in every page before its scripts: uses nothing from outside. */
function installFakePushManager(binding: string): void {
  if (typeof PushManager === 'undefined') return;
  type Held = { endpoint: string; keys: { p256dh: string; auth: string }; key: string };
  const call = (request: unknown) =>
    (window as unknown as Record<string, (request: unknown) => Promise<unknown>>)[binding]!(request);
  const toBase64url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  const fromBase64url = (text: string) =>
    Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
  const keyText = (key: unknown): string => {
    if (typeof key === 'string') return key.replace(/=+$/, '');
    if (key instanceof ArrayBuffer) return toBase64url(new Uint8Array(key));
    if (ArrayBuffer.isView(key)) return toBase64url(new Uint8Array(key.buffer, key.byteOffset, key.byteLength));
    throw new TypeError('applicationServerKey');
  };
  const subscription = (held: Held) => ({
    endpoint: held.endpoint,
    expirationTime: null,
    options: { userVisibleOnly: true, applicationServerKey: fromBase64url(held.key).buffer },
    getKey: (name: 'p256dh' | 'auth') => fromBase64url(held.keys[name]).buffer,
    toJSON: () => ({ endpoint: held.endpoint, expirationTime: null, keys: { ...held.keys } }),
    unsubscribe: () => call({ op: 'unsubscribe', endpoint: held.endpoint }),
  });
  PushManager.prototype.subscribe = async function (options?: PushSubscriptionOptionsInit) {
    const held = (await call({ op: 'subscribe', key: keyText(options?.applicationServerKey) })) as Held;
    return subscription(held) as unknown as PushSubscription;
  };
  PushManager.prototype.getSubscription = async function () {
    const held = (await call({ op: 'get' })) as Held | null;
    return held ? (subscription(held) as unknown as PushSubscription) : null;
  };
  PushManager.prototype.permissionState = async function () {
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  };
}

/** The worker's global as far as these helpers use it (this package has the DOM lib, not WebWorker's). */
interface WorkerScope {
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<{ postMessage(message: unknown): void }[]>;
  };
  NotificationEvent: new (type: string, init: { notification: Notification }) => Event;
  addEventListener(type: 'push', listener: () => void): void;
  dispatchEvent(event: Event): boolean;
}

/** Which context a worker serviceWorker() returned runs in: what its pushes' CDP sessions saw is kept per context. */
const workerContexts = new WeakMap<Worker, BrowserContext>();

/** The hosted build's service worker, once it runs for the site, with its pushes traced from here on. */
export async function serviceWorker(context: BrowserContext): Promise<Worker> {
  await waitFor(
    'the service worker to run',
    () => context.serviceWorkers().some((worker) => worker.url().endsWith('/sw.js')),
    {
      timeoutMs: 15_000,
      everyMs: 50,
    },
  );
  const worker = context.serviceWorkers().find((worker) => worker.url().endsWith('/sw.js'))!;
  workerContexts.set(worker, context);
  if (!traced.has(worker)) {
    await worker.evaluate(installPushTrace, TRACE);
    traced.set(worker, { before: seenIn(context).delivered });
  }
  return worker;
}

/** One CDP session per page for the pushes, with the registrations it has seen. */
const pushSessions = new WeakMap<Page, { cdp: CDPSession; registrations: Registration[] }>();
type Registration = { registrationId: string; scopeURL: string; isDeleted: boolean };
type Version = { versionId: string; registrationId: string; status: string; runningStatus: string };

/**
 * What the pushes' CDP sessions saw of the site's worker in each browser context, for a wait that times
 * out to say it: the pushes delivered, each version's last state (installing…activated, stopped…running)
 * and the errors the worker reported. Per context, not per origin: one check file keeps one origin for
 * all its tests. What the worker itself did with them is its trace (installPushTrace).
 */
type Seen = { delivered: number; versions: Map<string, Version>; errors: string[] };
const pushSeen = new WeakMap<BrowserContext, Seen>();
const seenIn = (context: BrowserContext | undefined): Seen => {
  if (!context) return { delivered: 0, versions: new Map(), errors: [] };
  let seen = pushSeen.get(context);
  if (!seen) pushSeen.set(context, (seen = { delivered: 0, versions: new Map(), errors: [] }));
  return seen;
};

/**
 * The worker's own account of its pushes, for a wait that times out to say where one stopped.
 * `steps` are the last of them, each after the milliseconds since the trace began: `push` (the event
 * came), `show` (the build's handler has read the owner and calls showNotification), `shown` or
 * `show failed` (it returned), `read during show` (a getNotifications call while a show had not
 * returned: what must not happen, see shown()) and `listed <n>` (a read returned).
 */
interface PushTrace {
  pushes: number;
  /** showNotification calls, and how many of them have returned. */
  shows: number;
  settled: number;
  steps: string[];
}

const TRACE = '__vibenchE2ePushTrace';
/** The workers traced, each with the pushes its context had been given before the trace began. */
const traced = new WeakMap<Worker, { before: number }>();

/**
 * Runs in the worker, once: uses nothing from outside. The build's code is not touched: a 'push'
 * listener after its own, and the registration's showNotification and getNotifications wrapped.
 */
function installPushTrace(name: string): void {
  const scope = self as unknown as WorkerScope & Record<string, unknown>;
  if (scope[name]) return;
  const began = Date.now();
  const trace = {
    pushes: 0,
    shows: 0,
    settled: 0,
    steps: [] as string[],
    holdMs: 0,
    release: undefined as (() => void) | undefined,
  };
  scope[name] = trace;
  let last = { at: 0, what: '', times: 0 };
  const step = (what: string) => {
    if (what === last.what) {
      last.times += 1;
      trace.steps[trace.steps.length - 1] = `${last.at} ${what} ×${last.times}`;
      return;
    }
    last = { at: Date.now() - began, what, times: 1 };
    trace.steps.push(`${last.at} ${what}`);
    if (trace.steps.length > 40) trace.steps.shift();
  };
  scope.addEventListener('push', () => {
    trace.pushes += 1;
    step('push');
  });
  const registration = scope.registration;
  const show = registration.showNotification.bind(registration);
  const list = registration.getNotifications.bind(registration);
  registration.showNotification = (title, options) => {
    trace.shows += 1;
    step('show');
    const go = (given = options) =>
      show(title, given)
        .then(
          () => step('shown'),
          (error: unknown) => {
            step(`show failed: ${error}`);
            throw error;
          },
        )
        .finally(() => {
          trace.settled += 1;
        });
    if (trace.holdMs <= 0) return go();
    // holdShowsForReads: the show goes right before the next read, without its icon so that it is at
    // the browser at once (an icon is fetched first, and the read would be there before the show);
    // or by itself, as it was called, once the time is up.
    return new Promise<void>((done) => {
      const release = (given = options) => {
        clearTimeout(timer);
        trace.release = undefined;
        done(go(given));
      };
      const timer = setTimeout(() => release(), trace.holdMs);
      trace.release = () => release({ ...options, icon: undefined });
    });
  };
  registration.getNotifications = (filter) => {
    trace.release?.();
    if (trace.shows > trace.settled) step('read during show');
    return list(filter).then((all) => {
      step(`listed ${all.length}`);
      return all;
    });
  };
}

/** What the worker's trace says now (its last 16 steps). */
async function pushTrace(worker: Worker): Promise<PushTrace> {
  return worker.evaluate((name) => {
    const { pushes, shows, settled, steps } = (self as unknown as Record<string, PushTrace>)[name]!;
    return { pushes, shows, settled, steps: steps.slice(-16) };
  }, TRACE);
}

/**
 * The timing shown() keeps away from, made certain: from now on a showNotification in the worker
 * waits up to `ms` for the next getNotifications read and goes right before it (without its icon, see
 * installPushTrace), so the read reaches the browser while the notification is being shown and
 * Chromium forgets it. Without a read in that time the show goes by itself, unchanged. 0 ends it.
 */
export async function holdShowsForReads(worker: Worker, ms: number): Promise<void> {
  await worker.evaluate(
    ({ name, ms }) => {
      (self as unknown as Record<string, { holdMs: number }>)[name]!.holdMs = ms;
    },
    { name: TRACE, ms },
  );
}

/**
 * A push with this payload to the site's service worker, as the push service would deliver it. The
 * session stays attached: detaching a second session from the page ends its WebAuthn virtual
 * authenticator environment, and the page could no longer log in with its passkey.
 */
export async function deliverPush(page: Page, data: string): Promise<void> {
  let session = pushSessions.get(page);
  const origin = new URL(page.url()).origin;
  const seen = seenIn(page.context());
  if (!session) {
    const cdp = await page.context().newCDPSession(page);
    const registrations: Registration[] = [];
    cdp.on('ServiceWorker.workerRegistrationUpdated', (event) => registrations.push(...event.registrations));
    cdp.on('ServiceWorker.workerVersionUpdated', (event) => {
      for (const { versionId, registrationId, status, runningStatus } of event.versions as Version[])
        seen.versions.set(versionId, { versionId, registrationId, status, runningStatus });
    });
    cdp.on('ServiceWorker.workerErrorReported', (event) =>
      seen.errors.push(`${event.errorMessage.errorMessage} (${event.errorMessage.sourceURL}:${event.errorMessage.lineNumber})`),
    );
    await cdp.send('ServiceWorker.enable');
    session = { cdp, registrations };
    pushSessions.set(page, session);
  }
  const { cdp, registrations } = session;
  const live = () => registrations.findLast((r) => r.scopeURL === `${origin}/` && !r.isDeleted);
  await waitFor('the service worker registration', () => live() !== undefined, { timeoutMs: 15_000, everyMs: 50 });
  await serviceWorker(page.context());
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: `${origin}/`, registrationId: live()!.registrationId, data });
  seen.delivered += 1;
}

/** A notification as the worker's registration lists it. */
export interface ShownNotification {
  title: string;
  body: string;
  tag: string;
  data: { kind: string; hostId: string | null; apiVersion: number | null; path: string };
}

export async function notifications(worker: Worker): Promise<ShownNotification[]> {
  return worker.evaluate(async () =>
    ((await (self as unknown as WorkerScope).registration.getNotifications()) as Notification[]).map(
      (shown) => ({
        title: shown.title,
        body: shown.body,
        tag: shown.tag,
        data: shown.data,
      }),
    ),
  );
}

/**
 * Waits for `count` notifications in all; returns the last listed (Chromium's order, not always the newest).
 * The notifications are not read before the worker has shown every push delivered (its trace): a
 * getNotifications that overlaps a showNotification makes Chromium forget that notification for good
 * (the read lists what is displayed, then deletes the stored notifications not among them, the one
 * being shown included). That was KI-92: polled every 50 ms, a read sometimes fell into that window.
 * So a check delivers its pushes one at a time and reads nothing between deliverPush and shown().
 */
export async function shown(worker: Worker, count: number): Promise<ShownNotification> {
  let list: ShownNotification[] | undefined;
  const seen = seenIn(workerContexts.get(worker));
  const pushes = seen.delivered - (traced.get(worker)?.before ?? 0);
  const describe = async () => ({
    delivered: seen.delivered,
    trace: await pushTrace(worker).catch((error: unknown) => String(error)),
    shown: list?.map((one) => `${one.title}｜${one.body}｜${one.tag}`) ?? 'not read yet',
    versions: [...seen.versions.values()],
    errors: seen.errors,
  });
  await waitFor(
    `the worker to show the ${pushes} pushes delivered`,
    async () => (await pushTrace(worker)).settled >= pushes,
    { timeoutMs: 10_000, everyMs: 20, describe },
  );
  await waitFor(`${count} notifications`, async () => (list = await notifications(worker)).length >= count, {
    timeoutMs: 10_000,
    everyMs: 50,
    describe,
  });
  return list!.at(-1)!;
}

export async function clearNotifications(worker: Worker): Promise<void> {
  await worker.evaluate(async () => {
    for (const shown of await (self as unknown as WorkerScope).registration.getNotifications())
      shown.close();
  });
}

/**
 * Clicks the newest notification with `tag` (the newest of all without one): a notificationclick on
 * the worker with that notification. With `cold`, the worker sees no window and the URL it would
 * open is returned instead of opened (no real click, so Chromium would not let it open one).
 */
export async function clickNotification(
  worker: Worker,
  { tag, cold = false }: { tag?: string; cold?: boolean } = {},
): Promise<string | null> {
  return worker.evaluate(
    async ({ tag, cold }) => {
      const scope = self as unknown as WorkerScope;
      const all = (await scope.registration.getNotifications(tag ? { tag } : undefined)) as Notification[];
      const notification = all.at(-1);
      if (!notification) throw new Error(`no notification${tag ? ` tagged ${tag}` : ''}`);
      let opened: string | null = null;
      const clients = scope.clients as unknown as Record<string, unknown>;
      if (cold) {
        clients.matchAll = async () => [];
        clients.openWindow = async (url: string) => {
          opened = url;
          return null;
        };
      }
      try {
        scope.dispatchEvent(new scope.NotificationEvent('notificationclick', { notification }));
        // The handler reads the owner from IndexedDB before it looks for a window.
        for (let waited = 0; waited < 5000 && cold && opened === null; waited += 20) await new Promise((done) => setTimeout(done, 20));
        if (!cold) await new Promise((done) => setTimeout(done, 300));
      } finally {
        delete clients.matchAll;
        delete clients.openWindow;
      }
      return opened;
    },
    { tag, cold },
  );
}

/** Posts a message to every window of the site from the worker, as it does after a click. */
export async function postFromWorker(worker: Worker, message: unknown): Promise<number> {
  return worker.evaluate(async (message) => {
    const windows = await (self as unknown as WorkerScope).clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windows) client.postMessage(message);
    return windows.length;
  }, message);
}
