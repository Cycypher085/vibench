// Test-only: the Server it is loaded into appends one JSON line to VIBENCH_E2E_REQUEST_LOG for every HTTP
// request and WebSocket upgrade that reaches any of its HTTP servers, before the Server handles it: kind,
// method, path with query, Origin. No other header and no body. A check reads it to show that a request
// never reached the host at all, where a page that saw its request fail proves only that it could not read
// the answer (test/hosted-sandbox.test.ts, security review SEC-C03). The harness loads it with
// BUN_OPTIONS=--preload; nothing in production does.
import { appendFileSync } from 'node:fs';
import { type IncomingMessage, Server } from 'node:http';

/** One line of the record. */
export interface HostRequest {
  kind: 'http' | 'upgrade';
  method?: string;
  path: string;
  origin?: string;
}

const log = process.env.VIBENCH_E2E_REQUEST_LOG;

if (log) {
  const emit = Server.prototype.emit;
  Server.prototype.emit = function (this: Server, event: string | symbol, ...args: unknown[]): boolean {
    if (event === 'request' || event === 'upgrade') {
      const request = args[0] as IncomingMessage;
      const line: HostRequest = {
        kind: event === 'request' ? 'http' : 'upgrade',
        method: request.method,
        path: request.url ?? '',
        origin: request.headers.origin,
      };
      appendFileSync(log, JSON.stringify(line) + '\n');
    }
    return emit.call(this, event, ...args);
  } as typeof emit;
}
