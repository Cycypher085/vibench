import type { EventSourceLike } from '../stream.ts';

// The push channel (GET /api/stream) over the tunnel, read as the browser's EventSource reads one
// (kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md「Web 连接、凭据和错误语义」): the body arrives in chunks cut at
// any byte, lines end with \n, \r\n or \r, `data:` lines of one event join with \n, comments and
// other fields are skipped, and only unnamed events reach onmessage. One event over 1 MiB fails
// the connection rather than growing without bound. Unlike the browser's, it does not reconnect by
// itself: an error closes it (readyState CLOSED) and PushStream starts a new one, over a new tunnel
// when the old one is gone.

export const SSE_EVENT_LIMIT = 1024 * 1024;

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

export class SseParser {
  onEvent: (data: string) => void = () => {};
  private readonly decoder = new TextDecoder('utf-8');
  private line = '';
  /** The last chunk ended with \r: a \n starting the next one belongs to that line end. */
  private afterCr = false;
  private data: string[] = [];
  private dataSize = 0;
  private event = '';

  push(bytes: Uint8Array): void {
    let text = this.decoder.decode(bytes, { stream: true });
    if (this.afterCr && text.startsWith('\n')) text = text.slice(1);
    this.afterCr = false;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char !== '\n' && char !== '\r') continue;
      this.take(this.line + text.slice(start, i));
      this.line = '';
      if (char === '\r') {
        if (i + 1 < text.length) {
          if (text[i + 1] === '\n') i++;
        } else this.afterCr = true;
      }
      start = i + 1;
    }
    this.line += text.slice(start);
    if (this.line.length + this.dataSize > SSE_EVENT_LIMIT) throw new Error('sse_event_too_large');
  }

  private take(line: string): void {
    if (line === '') return this.dispatch();
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') {
      this.data.push(value);
      this.dataSize += value.length + 1;
      if (this.dataSize > SSE_EVENT_LIMIT) throw new Error('sse_event_too_large');
    } else if (field === 'event') this.event = value;
  }

  private dispatch(): void {
    const data = this.data.join('\n');
    const named = this.event !== '' && this.event !== 'message';
    const had = this.data.length > 0;
    this.data = [];
    this.dataSize = 0;
    this.event = '';
    if (had && !named) this.onEvent(data);
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** An EventSource over `fetch` (the tunnel's): one connection, no reconnecting of its own. */
export function createTunnelEventSource(url: string, fetch: Fetch): EventSourceLike {
  const abort = new AbortController();
  const source: EventSourceLike & { readyState: number } = {
    readyState: CONNECTING,
    onmessage: null,
    onerror: null,
    close: () => {
      source.readyState = CLOSED;
      abort.abort();
    },
  };
  const fail = () => {
    if (source.readyState === CLOSED) return;
    source.readyState = CLOSED;
    abort.abort();
    source.onerror?.(new Event('error'));
  };
  void (async () => {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'text/event-stream' },
        signal: abort.signal,
      });
      const type = response.headers.get('content-type') ?? '';
      if (response.status !== 200 || !type.startsWith('text/event-stream') || !response.body) {
        await response.body?.cancel().catch(() => undefined);
        return fail();
      }
      if (source.readyState === CLOSED) return void response.body.cancel().catch(() => undefined);
      source.readyState = OPEN;
      const parser = new SseParser();
      parser.onEvent = (data) => {
        if (source.readyState === OPEN) source.onmessage?.(new MessageEvent('message', { data }));
      };
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (source.readyState === CLOSED) return void reader.cancel().catch(() => undefined);
        if (done) return fail();
        parser.push(value);
      }
    } catch {
      fail();
    }
  })();
  return source;
}
