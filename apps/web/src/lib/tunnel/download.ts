import { ApiError, bodyFailure } from '../api/client.ts';
import {
  DOWNLOAD_CLAIM_MS,
  DOWNLOAD_MESSAGE,
  DOWNLOAD_PATH,
  type DownloadRegistration,
  type PageMessage,
  type WorkerMessage,
} from './download-protocol.ts';

// Downloading an artifact on the hosted page (kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md「产物读取与下载」):
// the bytes come through this page's tunnel and go to the browser's own download through the
// service worker (sw/download.ts), a chunk at a time and only as far as the worker grants credit,
// so neither the page nor the worker ever holds the file. No blob of the whole file, ever: when
// the worker is not there to take it, the download says so and does not start.

type DownloadProblem =
  /** The page has no service worker in control yet (the first visit, or a hard reload). */
  | 'no_worker'
  /** The browser never asked the worker for it. */
  | 'not_claimed'
  /** The worker refused it: the page or the pairing it was for is gone. */
  | 'refused'
  /** Reading the file through the tunnel failed. */
  | 'failed';

export interface DownloadState {
  status: 'starting' | 'running' | 'done' | 'failed' | 'cancelled';
  received: number;
  /** The file's size: as registered, else as the tunnel's answer says once it came. */
  total: number | undefined;
  problem?: DownloadProblem;
  /** Why the read failed, as the connection said it (or the host's HTTP status). */
  detail?: string;
}

export interface DownloadHandle {
  readonly state: DownloadState;
  watch(listener: () => void): () => void;
  cancel(): void;
}

export interface DownloadsOptions {
  /** The service worker controlling this page (navigator.serviceWorker.controller). */
  worker: () => { postMessage(message: unknown, transfer: Transferable[]): void } | null | undefined;
  /** Opens the download's address as a plain navigation; an <a download> would skip the worker. */
  navigate: (url: string) => void;
  /** The file's bytes, through the tunnel. */
  open: (url: string, signal: AbortSignal) => Promise<Response>;
  /** The pairing's generation now. */
  generation: () => number | undefined;
  randomId?: () => string;
}

/** What the page uses to download (the stories play it with a stand-in). */
export interface DownloadStarter {
  start(url: string, filename: string, size: number | undefined): DownloadHandle;
  abortAll(): void;
}

export class Downloads implements DownloadStarter {
  private readonly options: DownloadsOptions;
  private readonly active = new Set<() => void>();

  constructor(options: DownloadsOptions) {
    this.options = options;
  }

  /**
   * Starts the browser's download of `url` as `filename`. `size` only when it is sure (the bytes
   * stored when submitted): the worker announces it as the Content-Length, which the body must match.
   */
  start(url: string, filename: string, size: number | undefined): DownloadHandle {
    const listeners = new Set<() => void>();
    const handle = {
      state: { status: 'starting', received: 0, total: size } as DownloadState,
      watch: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      cancel: () => finish({ status: 'cancelled' }),
    };
    const abort = new AbortController();
    const channel = new MessageChannel();
    const port = channel.port1;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let opening: Promise<void> | undefined;
    let credit = 0;
    let pending: Uint8Array | undefined;
    let pumping = false;
    let claimTimer: ReturnType<typeof setTimeout> | undefined;
    const set = (changes: Partial<DownloadState>) => {
      handle.state = { ...handle.state, ...changes };
      for (const listener of listeners) listener();
    };
    const finish = (changes: Partial<DownloadState>) => {
      if (['done', 'failed', 'cancelled'].includes(handle.state.status)) return;
      clearTimeout(claimTimer);
      this.active.delete(stopHere);
      if (changes.status !== 'done') {
        // The worker fails the browser's download; the tunnel's stream is cancelled.
        post({ type: 'abort' });
        abort.abort();
        void reader?.cancel().catch(() => undefined);
      }
      port.close();
      set(changes);
    };
    const stopHere = () => finish({ status: 'cancelled' });
    const post = (message: PageMessage, transfer: Transferable[] = []) => {
      try {
        port.postMessage(message, transfer);
      } catch {
        // The port is closed.
      }
    };
    const fail = (problem: DownloadProblem, detail?: string) =>
      finish({ status: 'failed', problem, ...(detail === undefined ? {} : { detail }) });
    let response: Response | undefined;

    const open = () =>
      (opening ??= (async () => {
        try {
          response = await this.options.open(url, abort.signal);
          if (!response.ok || !response.body) {
            await response.body?.cancel().catch(() => undefined);
            return fail('failed', `HTTP ${response.status}`);
          }
          reader = response.body.getReader();
          const length = Number(response.headers.get('content-length') ?? NaN);
          set({ status: 'running', total: handle.state.total ?? (Number.isSafeInteger(length) ? length : undefined) });
        } catch (error) {
          if (!abort.signal.aborted) fail('failed', reason(error));
        }
      })());

    /** Sends what the credit allows; reads from the tunnel only that far. */
    const pump = async () => {
      if (pumping) return;
      pumping = true;
      try {
        await open();
        while (reader && credit > 0 && handle.state.status === 'running') {
          if (!pending) {
            const { done, value } = await reader.read();
            if (handle.state.status !== 'running') return;
            if (done) {
              post({ type: 'end' });
              return finish({ status: 'done' });
            }
            pending = value;
          }
          // What the credit covers goes now, handed over (the tunnel's chunk itself when it is all of
          // its buffer, else a copy); the rest waits for more credit.
          const size = Math.min(credit, pending.byteLength);
          const whole = size === pending.byteLength && pending.byteOffset === 0 && size === pending.buffer.byteLength;
          const buffer =
            whole && pending.buffer instanceof ArrayBuffer ? pending.buffer : pending.slice(0, size).buffer;
          pending = size < pending.byteLength ? pending.subarray(size) : undefined;
          post({ type: 'chunk', data: buffer }, [buffer]);
          credit -= size;
          set({ received: handle.state.received + size });
        }
      } catch (error) {
        // Chromium hands the reader its own TypeError: the connection's reason is kept on the response.
        if (handle.state.status === 'running') fail('failed', reason(response ? bodyFailure(response, error) : error));
      } finally {
        pumping = false;
      }
    };

    const registered = new Promise<boolean>((resolve) => {
      port.onmessage = (event: MessageEvent<WorkerMessage>) => {
        const message = event.data;
        if (message.type === 'registered') resolve(true);
        else if (message.type === 'claimed') {
          clearTimeout(claimTimer);
          void open();
        } else if (message.type === 'credit') {
          credit += message.bytes;
          void pump();
        } else if (message.type === 'cancel') {
          resolve(false);
          if (handle.state.status === 'starting' && !reader) fail('refused');
          else finish({ status: 'cancelled' });
        }
      };
    });

    const worker = this.options.worker();
    const generation = this.options.generation();
    if (!worker || generation === undefined) {
      fail('no_worker');
      return handle;
    }
    this.active.add(stopHere);
    const id = (this.options.randomId ?? randomId)();
    const registration: DownloadRegistration = { type: DOWNLOAD_MESSAGE, id, filename, size, generation };
    worker.postMessage(registration, [channel.port2]);
    void registered.then((ok) => {
      if (!ok || handle.state.status !== 'starting') return;
      claimTimer = setTimeout(() => fail('not_claimed'), DOWNLOAD_CLAIM_MS);
      this.options.navigate(`${DOWNLOAD_PATH}${id}`);
    });
    return handle;
  }

  /** The page is going away, or the pairing changed: every download still going stops. */
  abortAll(): void {
    for (const stop of [...this.active]) stop();
  }
}

/** What a failure says beside the download: the connection's reason, never an error's class name. */
function reason(error: unknown): string {
  if (error instanceof ApiError) return error.detail ?? error.message;
  return error instanceof Error ? error.message : String(error);
}

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
