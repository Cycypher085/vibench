// What the hosted page and its service worker say to each other about a download
// (sw/download.ts is the worker's side, download.ts the page's): the registration the page posts to
// the worker with a MessagePort, and the messages on that port.

export const DOWNLOAD_PATH = '/__download/';
export const DOWNLOAD_MESSAGE = 'vibench-download';
/** The bytes the worker lets the page send ahead of the download: what it may hold at once. */
export const DOWNLOAD_WINDOW = 256 * 1024;
/** How long a registered download waits for the browser to claim it. */
export const DOWNLOAD_CLAIM_MS = 30_000;

export interface DownloadRegistration {
  type: typeof DOWNLOAD_MESSAGE;
  id: string;
  filename: string;
  size: number | undefined;
  generation: number;
}

/** The page's messages on the port: the bytes, their end, or giving up. */
export type PageMessage = { type: 'chunk'; data: ArrayBuffer } | { type: 'end' } | { type: 'abort' };
/** The worker's: registered, claimed by the browser's download, credit for more, or the download cancelled. */
export type WorkerMessage =
  | { type: 'registered' }
  | { type: 'claimed' }
  | { type: 'credit'; bytes: number }
  | { type: 'cancel' };

export function isRegistration(value: unknown): value is DownloadRegistration {
  const message = value as DownloadRegistration;
  return (
    typeof value === 'object' &&
    value !== null &&
    message.type === DOWNLOAD_MESSAGE &&
    typeof message.id === 'string' &&
    /^[0-9a-f]{32}$/.test(message.id) &&
    typeof message.filename === 'string' &&
    message.filename.length <= 1024 &&
    (message.size === undefined || (Number.isSafeInteger(message.size) && message.size >= 0)) &&
    Number.isSafeInteger(message.generation)
  );
}

/** A file name the browser can save as given: no control characters, no path, never empty. */
export function safeFilename(name: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '_')
    .trim();
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? 'download' : cleaned;
}
