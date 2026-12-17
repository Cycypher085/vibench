import {
  DOWNLOAD_CLAIM_MS,
  DOWNLOAD_PATH,
  DOWNLOAD_WINDOW,
  type DownloadRegistration,
  isRegistration,
  type PageMessage,
  safeFilename,
  type WorkerMessage,
} from '../src/lib/tunnel/download-protocol.ts';

// The service worker's one fetch exception (kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md「产物读取与下载」): a
// download of a hosted page's artifact, at /__download/<random 128-bit id>. The page that owns the
// tunnel registers the id with a MessagePort (bound to that page and to the pairing's generation);
// the first fetch of the path within 30 seconds claims it, once; the worker answers with an attachment
// whose body the page fills through the port, only as far as the worker grants credit, which it does
// as the browser's download takes the bytes. The worker holds no credentials, opens no tunnel and
// caches nothing; the page closing, the pairing changing or either side cancelling ends it.
//
// Checked in Chromium and WebKit (tmp/hosted-pwa-relay/work/hpr-tunnel-web/download-proto/): the page
// must start it as a plain navigation (an <a download> skips the worker in both); a navigation's
// FetchEvent has no clientId in WebKit, so the page is the one that registered; WebKit drops a worker
// whose last page closed without failing the download, so the page ends its downloads on pagehide
// and the worker checks every second that the page is still there.

const OWNER_CHECK_MS = 1000;

interface Held {
  registration: DownloadRegistration;
  clientId: string;
  port: MessagePort;
  expires: number;
}

export interface BrokerOptions {
  clients: { get(id: string): Promise<unknown> };
  /** The pairing's generation now (IndexedDB); a download registered for another is refused. */
  generation: () => Promise<number | undefined>;
  now?: () => number;
}

function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export class DownloadBroker {
  private readonly options: BrokerOptions;
  private readonly now: () => number;
  private readonly held = new Map<string, Held>();

  constructor(options: BrokerOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  /** A page's registration (its message event): kept for 30 seconds, answered on its port. */
  register(data: unknown, source: { id: string } | null | undefined, port: MessagePort | undefined): void {
    if (!isRegistration(data) || !source?.id || !port) return;
    const now = this.now();
    for (const [id, held] of this.held) if (held.expires <= now) this.forget(id);
    this.held.set(data.id, { registration: data, clientId: source.id, port, expires: now + DOWNLOAD_CLAIM_MS });
    port.postMessage({ type: 'registered' } satisfies WorkerMessage);
  }

  /**
   * The answer to /__download/<id>: the stream; or, for what is not (or no longer) a download, 204,
   * which ends the navigation and leaves the page where it was (an error page would replace the app).
   */
  async respond(pathname: string): Promise<Response> {
    const id = pathname.slice(DOWNLOAD_PATH.length);
    const held = this.held.get(id);
    this.held.delete(id);
    if (!held || held.expires <= this.now()) return refused();
    const [owner, generation] = await Promise.all([
      this.options.clients.get(held.clientId),
      this.options.generation().catch(() => undefined),
    ]);
    if (!owner || generation !== held.registration.generation) {
      held.port.postMessage({ type: 'cancel' } satisfies WorkerMessage);
      held.port.close();
      return refused();
    }
    return this.stream(held);
  }

  private stream({ registration, clientId, port }: Held): Response {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    let outstanding = 0;
    let waiting: (() => void) | undefined;
    let ended = false;
    const wake = () => {
      const resolve = waiting;
      waiting = undefined;
      resolve?.();
    };
    const stop = () => {
      ended = true;
      clearInterval(watchdog);
      port.onmessage = null;
      port.close();
      wake();
    };
    // The page that feeds it is gone (closed, crashed): the download fails instead of hanging.
    const watchdog = setInterval(() => {
      void this.options.clients.get(clientId).then((owner) => {
        if (owner || ended) return;
        controller.error(new Error('page gone'));
        stop();
      });
    }, OWNER_CHECK_MS);
    port.onmessage = (event: MessageEvent<PageMessage>) => {
      if (ended) return;
      const message = event.data;
      if (message?.type === 'chunk' && message.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(message.data);
        if (bytes.byteLength > outstanding) {
          controller.error(new Error('beyond credit'));
          port.postMessage({ type: 'cancel' } satisfies WorkerMessage);
          return stop();
        }
        outstanding -= bytes.byteLength;
        controller.enqueue(bytes);
        wake();
      } else if (message?.type === 'end') {
        controller.close();
        stop();
      } else {
        controller.error(new Error('aborted by the page'));
        stop();
      }
    };
    const body = new ReadableStream<Uint8Array>(
      {
        start: (c) => {
          controller = c;
        },
        pull: (c) => {
          if (ended) return;
          const want = (c.desiredSize ?? 0) - outstanding;
          if (want > 0 && (want >= 32 * 1024 || outstanding === 0)) {
            outstanding += want;
            port.postMessage({ type: 'credit', bytes: want } satisfies WorkerMessage);
          }
          return new Promise<void>((resolve) => (waiting = resolve));
        },
        cancel: () => {
          if (ended) return;
          port.postMessage({ type: 'cancel' } satisfies WorkerMessage);
          stop();
        },
      },
      new ByteLengthQueuingStrategy({ highWaterMark: DOWNLOAD_WINDOW }),
    );
    port.postMessage({ type: 'claimed' } satisfies WorkerMessage);
    const headers = new Headers({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': disposition(safeFilename(registration.filename)),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (registration.size !== undefined) headers.set('Content-Length', String(registration.size));
    return new Response(body, { status: 200, headers });
  }

  private forget(id: string): void {
    const held = this.held.get(id);
    this.held.delete(id);
    held?.port.close();
  }
}

function refused(): Response {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
