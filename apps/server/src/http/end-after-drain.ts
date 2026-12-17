import type { RequestListener, ServerResponse } from 'node:http';

/** A body this large is written first, and end() waits for it to be sent. */
const LARGE = 64 * 1024;

type Callback = () => void;

/**
 * On Bun, node:http starts a response's keep-alive timer at end(), not once its bytes are sent, and closes the
 * connection when it fires, whatever is still on its way: a 64 MB download handed over in one end() was cut off
 * about 7 s in for a reader at 2 MB/s (keepAliveTimeout 5 s, private archive: 2026-12-09-rl-p5-dl.md). Hono's adapter
 * ends every response whose body is bytes that way. This holds end() until what was written has drained, so only
 * what fits in the socket's buffers is left when the timer starts; a streamed body already ends that way.
 */
export function endAfterDrain(listener: RequestListener): RequestListener {
  return (req, res) => {
    const end = res.end.bind(res) as (chunk?: unknown, encoding?: BufferEncoding, callback?: Callback) => ServerResponse;
    res.end = ((chunk?: unknown, encoding?: unknown, callback?: unknown) => {
      if (typeof chunk === 'function') [chunk, encoding, callback] = [undefined, undefined, chunk];
      else if (typeof encoding === 'function') [encoding, callback] = [undefined, encoding];
      const size = byteLength(chunk, encoding as BufferEncoding | undefined);
      if (size <= LARGE && !res.writableNeedDrain) return end(chunk, encoding as BufferEncoding | undefined, callback as Callback | undefined);
      if (size > 0) {
        // end(chunk) would have given the length; write() alone would send it chunked.
        if (!res.headersSent && !res.hasHeader('content-length') && !res.hasHeader('transfer-encoding')) res.setHeader('Content-Length', size);
        res.write(chunk as Uint8Array | string, encoding as BufferEncoding);
      }
      if (!res.writableNeedDrain) return end(callback as Callback | undefined);
      res.once('drain', () => end(callback as Callback | undefined));
      return res;
    }) as ServerResponse['end'];
    return listener(req, res);
  };
}

function byteLength(chunk: unknown, encoding: BufferEncoding | undefined): number {
  if (chunk === undefined || chunk === null) return 0;
  if (typeof chunk === 'string') return Buffer.byteLength(chunk, encoding);
  return (chunk as Uint8Array).byteLength;
}
