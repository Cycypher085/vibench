import { describe, expect, it } from 'vitest';
import { createTunnelEventSource, SSE_EVENT_LIMIT, SseParser } from '../src/lib/tunnel/sse.ts';

// The push channel over the tunnel (tunnel-spec「Web 连接、凭据和错误语义」): the SSE text arrives in
// chunks cut anywhere, even inside a character, and is read the way the browser's EventSource would.

const encoder = new TextEncoder();

function collect(parser: SseParser) {
  const events: string[] = [];
  parser.onEvent = (data) => events.push(data);
  return events;
}

describe('解析', () => {
  const text =
    'data: {"type":"ready","名":"冬"}\n\n: ping\n\ndata: line one\ndata:line two\n\nevent: other\ndata: x\n\ndata: crlf\r\n\r\n';
  const expected = ['{"type":"ready","名":"冬"}', 'line one\nline two', 'crlf'];

  it('一次读完', () => {
    const parser = new SseParser();
    const events = collect(parser);
    parser.push(encoder.encode(text));
    expect(events).toEqual(expected);
  });

  it('在任意一个字节处切成两块（包括汉字中间、\\r\\n 中间），结果都一样', () => {
    const bytes = encoder.encode(text);
    for (let cut = 1; cut < bytes.length; cut++) {
      const parser = new SseParser();
      const events = collect(parser);
      parser.push(bytes.subarray(0, cut));
      parser.push(bytes.subarray(cut));
      expect(events, `cut at ${cut}`).toEqual(expected);
    }
  });

  it('一个字节一个字节地来', () => {
    const parser = new SseParser();
    const events = collect(parser);
    for (const byte of encoder.encode(text)) parser.push(Uint8Array.of(byte));
    expect(events).toEqual(expected);
  });

  it('只有 \\r 换行也认', () => {
    const parser = new SseParser();
    const events = collect(parser);
    parser.push(encoder.encode('data: a\r\rdata: b\r'));
    parser.push(encoder.encode('\r'));
    expect(events).toEqual(['a', 'b']);
  });

  it('单个事件超过 1 MiB：抛错（调用方断开），不再往下攒', () => {
    const parser = new SseParser();
    collect(parser);
    const big = 'x'.repeat(64 * 1024);
    expect(() => {
      for (let i = 0; i <= SSE_EVENT_LIMIT / big.length; i++) parser.push(encoder.encode(`data: ${big}\n`));
    }).toThrow('sse_event_too_large');
  });

  it('一行没有换行却超过 1 MiB 同样抛错', () => {
    const parser = new SseParser();
    collect(parser);
    expect(() => parser.push(encoder.encode(`data: ${'y'.repeat(SSE_EVENT_LIMIT + 1)}`))).toThrow(
      'sse_event_too_large',
    );
  });
});

describe('EventSource 的样子', () => {
  function streamOf(chunks: string[]) {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
    return {
      body,
      push: (text: string) => controller.enqueue(encoder.encode(text)),
      end: () => controller.close(),
      fail: () => controller.error(new Error('gone')),
      chunks,
    };
  }

  it('收到事件就 onmessage；正文结束算断开：readyState 变 CLOSED，onerror', async () => {
    const stream = streamOf([]);
    const asked: Array<{ url: string; init: RequestInit }> = [];
    const source = createTunnelEventSource('/api/stream?sessionId=s', async (url, init) => {
      asked.push({ url, init: init! });
      return new Response(stream.body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    expect(source.readyState).toBe(0);
    const messages: string[] = [];
    let errors = 0;
    source.onmessage = (event) => messages.push(event.data as string);
    source.onerror = () => (errors += 1);
    stream.push('data: {"type":"ready"}\n\n');
    await new Promise((r) => setTimeout(r, 0));
    expect(source.readyState).toBe(1);
    expect(messages).toEqual(['{"type":"ready"}']);
    expect(asked[0]!.url).toBe('/api/stream?sessionId=s');
    expect(new Headers(asked[0]!.init.headers).get('accept')).toBe('text/event-stream');
    stream.end();
    await new Promise((r) => setTimeout(r, 0));
    expect(source.readyState).toBe(2);
    expect(errors).toBe(1);
  });

  it('不是 200 或不是 event-stream：直接 CLOSED + onerror', async () => {
    for (const response of [
      new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } }),
      new Response('x', { status: 200, headers: { 'content-type': 'text/plain' } }),
    ]) {
      const source = createTunnelEventSource('/api/stream', async () => response);
      let errors = 0;
      source.onerror = () => (errors += 1);
      await new Promise((r) => setTimeout(r, 0));
      expect(source.readyState).toBe(2);
      expect(errors).toBe(1);
    }
  });

  it('close() 中止请求，之后什么都不再调用', async () => {
    const stream = streamOf([]);
    let signal: AbortSignal | undefined;
    const source = createTunnelEventSource('/api/stream', async (_url, init) => {
      signal = init?.signal ?? undefined;
      return new Response(stream.body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const messages: string[] = [];
    source.onmessage = (event) => messages.push(event.data as string);
    let errors = 0;
    source.onerror = () => (errors += 1);
    await new Promise((r) => setTimeout(r, 0));
    source.close();
    expect(signal?.aborted).toBe(true);
    expect(source.readyState).toBe(2);
    stream.push('data: late\n\n');
    await new Promise((r) => setTimeout(r, 0));
    expect(messages).toEqual([]);
    expect(errors).toBe(0);
  });
});
