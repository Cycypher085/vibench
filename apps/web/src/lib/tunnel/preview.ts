import { EMBED_LIMIT, isPageFragment, PAGE_SKELETON, stripPageMetas } from '@vibench/connection/artifact-page';
import { fileKind } from '../files.ts';

// Artifacts on the hosted page (kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md「产物读取与下载」, PRD 功能 10). The
// page cannot point an <img> or an <iframe> at the host: the bytes come through the tunnel, into
// memory, and only so far. An image, an HTML page or an SVG is read whole only up to 10 MiB, whatever
// size it claims; an image only when its header says at most 20 megapixels, so a tiny file cannot
// make the page decode a huge one; HTML and SVG only in a sandboxed frame (no scripts, no same
// origin, nothing it can navigate or open), under a CSP of their own that lets them fetch nothing.
// Anything else, or bigger, is a download through the service worker (download.ts). At most two
// previews are read at once; a preview no one shows any more is cancelled and its URL revoked. With
// a sandbox site (lib/page-sandbox.ts) an HTML page is read the same way into text instead, which
// goes to that site's frame and runs there, never at this page's origin, and makes no blob.
//
// A preview's blob: URL is the app's own origin, and a browser can open it as a page by itself
// (pasted into the address bar, dragged to the tab strip; security review 4). So every blob made here
// is of a type that runs nothing as a page (PREVIEW_TYPES): a raster image typed by its own header,
// never by the type it was submitted with; an SVG thumbnail drawn into a PNG first; HTML and SVG
// pages behind their CSP. A PDF is not previewed at all (security review 11): the browser's viewer
// shows nothing in a sandboxed frame, and without one it would read the app's own origin.

/** The most a preview reads, 10 MiB: the same as the Mac's own embedded preview reads of a page (`?view=embed`). */
export const PREVIEW_LIMIT = EMBED_LIMIT;
export const PIXEL_LIMIT = 20_000_000;
const PREVIEW_CONCURRENCY = 2;
/** What an artifact's own page may load inside its frame: its inline styles and images, nothing from anywhere. */
export const ARTIFACT_DOCUMENT_CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'";

/**
 * What a preview's blob may be: types a browser shows as an image or as a page under its CSP, running
 * nothing, when the blob: URL is opened on its own (an SVG or a PDF would, at the app's origin).
 */
export const PREVIEW_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/gif',
  'image/jpeg',
  'image/webp',
  'text/html;charset=utf-8',
]);

export type HostedPlan = 'image' | 'svg' | 'page' | 'text' | 'download';

/** What the hosted page does with a file of this type and size. */
export function hostedPlan({ mime, size }: { mime: string; size: number }): HostedPlan {
  const kind = fileKind(mime);
  if (kind === 'text') return 'text';
  if (kind === 'other' || kind === 'pdf' || size > PREVIEW_LIMIT) return 'download';
  if (kind === 'image') return isSvg(mime) ? 'svg' : 'image';
  return kind;
}

function isSvg(mime: string): boolean {
  return mime.split(';')[0]!.trim().toLowerCase() === 'image/svg+xml';
}

export type RasterType = 'image/png' | 'image/gif' | 'image/jpeg' | 'image/webp';

/** Which raster image its header says this is (PNG, GIF, JPEG, WebP); undefined for anything else, an SVG too. */
export function rasterType(bytes: Uint8Array): RasterType | undefined {
  const ascii = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 3) === 'PNG') return 'image/png';
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  return undefined;
}

/** An image's size from its header, before anything decodes it: PNG, GIF, JPEG, WebP; undefined for anything else. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
  if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(1, 3) === 'PNG' && ascii(12, 4) === 'IHDR')
    return { width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length >= 13 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return gifSize(bytes, view);
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes, view);
  if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP')
    return webpSize(bytes, view, ascii(12, 4));
  return undefined;
}

/**
 * A GIF's logical screen and its first image together (security review 7): Chromium grows the canvas
 * to a first frame bigger than the screen, so a 1×1 screen can hide a 16000² frame. Read up to that
 * first image descriptor, past the colour table and the extensions; without one, nothing.
 */
function gifSize(bytes: Uint8Array, view: DataView): { width: number; height: number } | undefined {
  const screen = { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  const packed = bytes[10]!;
  let at = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0);
  while (at < bytes.length) {
    const block = bytes[at]!;
    if (block === 0x2c) {
      if (at + 9 > bytes.length) return undefined;
      const left = view.getUint16(at + 1, true);
      const top = view.getUint16(at + 3, true);
      return {
        width: Math.max(screen.width, left + view.getUint16(at + 5, true)),
        height: Math.max(screen.height, top + view.getUint16(at + 7, true)),
      };
    }
    // An extension: its label, then data sub-blocks until an empty one. Anything else (the trailer) ends it.
    if (block !== 0x21) return undefined;
    at += 2;
    while (at < bytes.length && bytes[at] !== 0) at += 1 + bytes[at]!;
    at += 1;
  }
  return undefined;
}

function jpegSize(bytes: Uint8Array, view: DataView): { width: number; height: number } | undefined {
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Start of frame (not DHT C4, JPG C8, DAC CC): its height and width.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    if (marker === 0xd9 || marker === 0xda) return undefined;
    at += 2 + view.getUint16(at + 2);
  }
  return undefined;
}

function webpSize(bytes: Uint8Array, view: DataView, chunk: string): { width: number; height: number } | undefined {
  if (chunk === 'VP8X')
    return {
      width: 1 + (view.getUint8(24) | (view.getUint16(25, true) << 8)),
      height: 1 + (view.getUint8(27) | (view.getUint16(28, true) << 8)),
    };
  if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    const bits = view.getUint32(21, true);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a)
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  return undefined;
}

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${ARTIFACT_DOCUMENT_CSP}">`;
/** The frame's documents are written as UTF-8 (the artifact is read as UTF-8): said, or the frame guesses windows-1252. */
const PAGE_TYPE = 'text/html;charset=utf-8';

/**
 * An HTML artifact as its frame gets it: as a page shows it (pageDocument), then the strict CSP first
 * of all (after the doctype, which must stay first), its own CSP and refresh metas taken out
 * (stripPageMetas, the same as an embedded preview's page).
 */
export function sandboxDocument(bytes: Uint8Array): string {
  const cleaned = stripPageMetas(pageDocument(bytes));
  const doctype = /^\s*<!doctype[^>]*>/i.exec(cleaned);
  return doctype ? doctype[0] + CSP_META + cleaned.slice(doctype[0].length) : CSP_META + cleaned;
}

/**
 * An HTML file, read as UTF-8, as a page shows it: a page fragment (the design skill's format, no
 * <!doctype> or <html>) after PAGE_SKELETON, its byte order mark dropped; a complete document as it
 * is. The same text as the Mac's own page gets from …/files/:fileId?view=page.
 */
export function pageDocument(bytes: Uint8Array): string {
  const html = new TextDecoder().decode(bytes);
  return isPageFragment(bytes) ? PAGE_SKELETON + html : html;
}

/** An SVG artifact as its frame gets it: a page holding only an <img> of it, where an SVG runs no script and loads nothing. */
export function svgDocument(svg: Uint8Array): string {
  return (
    `<!doctype html>${CSP_META}<style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center}` +
    `img{max-width:100%;max-height:100%}</style><img alt="" src="${svgDataUrl(svg)}">`
  );
}

/** An SVG as a data: URL, for an <img>: opened on its own it is an opaque origin, never the app's. */
export function svgDataUrl(svg: Uint8Array): string {
  let binary = '';
  for (const byte of svg) binary += String.fromCharCode(byte);
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/** `image`: a raster image or an SVG's thumbnail, for an <img>; `page`, `svg_page`: a sandboxed frame's document. */
export type PreviewKind = 'image' | 'page' | 'svg_page';

export class PreviewError extends Error {
  readonly reason: 'too_large' | 'too_many_pixels' | 'unknown_size' | 'failed' | 'cancelled';
  constructor(reason: PreviewError['reason'], cause?: unknown) {
    super(reason, { cause });
    this.name = 'PreviewError';
    this.reason = reason;
  }
}

export interface PreviewLoaderOptions {
  /** The page's fetch for the artifact's bytes (the version gate's, over the tunnel). */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  /** An SVG drawn into a PNG (svg-thumbnail.ts in the browser): what an SVG's thumbnail is. */
  rasterize: (svg: Uint8Array) => Promise<Blob>;
}

/** What is made of the bytes read; `read` reads more for it (a page's files) within what is left of the limit. */
type Finish = (bytes: Uint8Array, read: (url: string) => Promise<Uint8Array>) => Promise<Made>;

/** What a read made: a blob: URL to revoke once let go, or a page's text. */
interface Made {
  value: string;
  objectUrl: boolean;
}

interface Entry {
  users: number;
  abort: AbortController;
  result: Promise<string>;
  /** The blob: URL it made, revoked when the last user lets go. */
  url: string | undefined;
  start: (() => void) | undefined;
  fail: (error: PreviewError) => void;
}

export class PreviewLoader {
  private readonly options: PreviewLoaderOptions;
  private readonly entries = new Map<string, Entry>();
  private readonly queue: Entry[] = [];
  private running = 0;

  constructor(options: PreviewLoaderOptions) {
    this.options = options;
  }

  /** A preview of `url` as `kind`: shared with whoever shows it too, until the last one lets go. */
  acquire(
    url: string,
    { kind, mime }: { kind: PreviewKind; mime: string },
  ): { result: Promise<string>; release: () => void } {
    return this.share(`${kind}:${url}`, () => this.make(url, (bytes) => this.blob(bytes, kind, mime)));
  }

  /**
   * An HTML artifact's document as text, as a page shows it (pageDocument: a fragment after its
   * skeleton), for the sandbox site's frame, where it runs: within the same limit and turns as a
   * preview, and no blob, so nothing of it can be opened at this page's origin. No CSP of its own:
   * the frame has the sandbox site's. `inline`: what the page uses of the files its Artifact brought
   * written into it (lib/artifact-bundle.ts), each read by `read` through the same limit, the page
   * and its files together held within PREVIEW_LIMIT.
   */
  acquireDocument(
    url: string,
    inline?: (html: string, read: (url: string) => Promise<Uint8Array>) => Promise<string>,
  ): { result: Promise<string>; release: () => void } {
    return this.share(`${inline ? 'bundle' : 'document'}:${url}`, () =>
      this.make(url, async (bytes, read) => ({
        value: inline ? await inline(pageDocument(bytes), read) : pageDocument(bytes),
        objectUrl: false,
      })),
    );
  }

  private share(key: string, make: () => Entry): { result: Promise<string>; release: () => void } {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = make();
      this.entries.set(key, entry);
    }
    entry.users += 1;
    const held = entry;
    let released = false;
    return {
      result: held.result,
      release: () => {
        if (released) return;
        released = true;
        held.users -= 1;
        if (held.users > 0) return;
        this.entries.delete(key);
        held.abort.abort();
        held.fail(new PreviewError('cancelled'));
        const waiting = this.queue.indexOf(held);
        if (waiting >= 0) this.queue.splice(waiting, 1);
        if (held.url) this.options.revokeObjectURL(held.url);
      },
    };
  }

  private make(url: string, finish: Finish): Entry {
    const abort = new AbortController();
    let begin!: () => void;
    const started = new Promise<void>((resolve) => (begin = resolve));
    const entry: Entry = { users: 0, abort, url: undefined, start: begin, fail: () => {}, result: Promise.resolve('') };
    // Let go before it was read (or while), it fails as cancelled; read, it is the preview's blob: URL
    // (or the page's text).
    entry.result = new Promise<string>((resolve, reject) => {
      entry.fail = reject;
      void started
        .then(() => this.read(url, abort.signal, finish))
        .then(
          (made) => {
            if (abort.signal.aborted) return made.objectUrl ? this.options.revokeObjectURL(made.value) : undefined;
            if (made.objectUrl) entry.url = made.value;
            resolve(made.value);
          },
          (error: unknown) => {
            // Whatever was still on its way (the rest of a body too large) stops.
            abort.abort();
            reject(error);
          },
        )
        .finally(() => {
          this.running -= 1;
          this.next();
        });
    });
    entry.result.catch(() => undefined);
    this.queue.push(entry);
    this.next();
    return entry;
  }

  private next(): void {
    while (this.running < PREVIEW_CONCURRENCY && this.queue.length) {
      const entry = this.queue.shift()!;
      this.running += 1;
      entry.start?.();
      entry.start = undefined;
    }
  }

  private async read(url: string, signal: AbortSignal, finish: Finish): Promise<Made> {
    let held = 0;
    const read = async (next: string) => {
      const bytes = await this.fetchCapped(next, signal, PREVIEW_LIMIT - held);
      held += bytes.byteLength;
      return bytes;
    };
    return finish(await read(url), read);
  }

  /** The body of `url`, never more than `limit` bytes held. */
  private async fetchCapped(url: string, signal: AbortSignal, limit: number): Promise<Uint8Array> {
    if (signal.aborted) throw new PreviewError('cancelled');
    let response: Response;
    try {
      response = await this.options.fetch(url, { signal });
    } catch (error) {
      throw new PreviewError(signal.aborted ? 'cancelled' : 'failed', error);
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw new PreviewError('failed', response.status);
    }
    return readCapped(response.body, signal, limit);
  }

  /** The preview's blob: URL, of a type that runs nothing opened on its own (PREVIEW_TYPES). */
  private async blob(bytes: Uint8Array, kind: PreviewKind, mime: string): Promise<Made> {
    const blob = await this.blobOf(bytes, kind, mime);
    if (!PREVIEW_TYPES.has(blob.type)) throw new PreviewError('failed', blob.type);
    return { value: this.options.createObjectURL(blob), objectUrl: true };
  }

  /** What the bytes become for their place. */
  private async blobOf(bytes: Uint8Array, kind: PreviewKind, mime: string): Promise<Blob> {
    if (kind === 'page') return new Blob([sandboxDocument(bytes)], { type: PAGE_TYPE });
    if (kind === 'svg_page') return new Blob([svgDocument(bytes)], { type: PAGE_TYPE });
    if (isSvg(mime)) {
      try {
        return await this.options.rasterize(bytes);
      } catch (error) {
        throw new PreviewError('failed', error);
      }
    }
    const type = rasterType(bytes);
    const size = type && imageSize(bytes);
    if (!size) throw new PreviewError('unknown_size');
    if (size.width * size.height > PIXEL_LIMIT) throw new PreviewError('too_many_pixels');
    return new Blob([bytes as BlobPart], { type });
  }
}

/** The whole body, but never more than `limit` bytes held: past it the read stops and is cancelled. */
async function readCapped(body: ReadableStream<Uint8Array>, signal: AbortSignal, limit: number): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let held = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      held += value.byteLength;
      if (held > limit) {
        await reader.cancel().catch(() => undefined);
        throw new PreviewError('too_large');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof PreviewError) throw error;
    throw new PreviewError(signal.aborted ? 'cancelled' : 'failed', error);
  }
  const bytes = new Uint8Array(held);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}
