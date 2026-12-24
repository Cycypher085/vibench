import { getRequestListener } from '@hono/node-server';
import type { IncomingMessage, RequestListener, Server } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import { type AddressInfo, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { cliRoutePermission, isCliAuthorizationRoute, WORKER_EXPORT_PATH } from './cli-access.ts';
import type { Logger } from '../logger.ts';

export interface DeviceEntryOptions {
  fetch: (request: Request) => Response | Promise<Response>;
}

/**
 * The code `vibench status` shows for a failed listen. Bun reports every failure as EADDRINUSE (errno 0), also for an
 * address this machine does not have, which Node reports as EADDRNOTAVAIL: at boot the tailnet address is not
 * there yet, and status would say the port is taken (server-on-bun M14). Only an IP address can be looked up
 * among the interfaces; a wildcard is always there.
 */
export function listenErrorCode(
  error: NodeJS.ErrnoException,
  bind: string,
  interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces(),
): string {
  const code = error.code ?? String(error);
  if (code !== 'EADDRINUSE' || isIP(bind) === 0 || bind === '0.0.0.0' || bind === '::') return code;
  const local = Object.values(interfaces).some((addresses) => addresses?.some((info) => info.address === bind));
  return local ? code : 'EADDRNOTAVAIL';
}

/** The routes a sub-device uses: its dispatcher's pairing, downloads, install script, and the command line's. */
const DEVICE_ROUTES = /^\/(dispatcher|agent\/v1|cli\/download|healthz)(\/|$)/;

/**
 * The entrance for the other Macs (VIBENCH_DEVICE_BIND): the reverse of the browser entrance (web-entry.ts). It
 * passes device routes, CLI authorization and CLI bearer routes to the app. Web logins and cookie-authenticated
 * API calls stay on the browser or main entrance. The dispatcher's WebSocket is the runtime's upgrade handler, as on the
 * main port.
 */
export function createDeviceEntry(options: DeviceEntryOptions): RequestListener {
  const app = getRequestListener(options.fetch);
  return (req, res) => {
    const path = pathOf(req);
    if (DEVICE_ROUTES.test(path)) return app(req, res);
    const method = req.method ?? '';
    if (req.headers.cookie === undefined) {
      const bearer = req.headers.authorization?.startsWith('Bearer ');
      if (req.headers['x-vibench-session'] !== undefined) {
        if (bearer && method === 'GET' && path === WORKER_EXPORT_PATH) return app(req, res);
      } else if (isCliAuthorizationRoute(method, path) || (bearer && cliRoutePermission(method, path)))
        return app(req, res);
    }
    res.statusCode = 404;
    res.setHeader('Content-Length', '0');
    res.end();
  };
}

/**
 * The path as the app will see it: the request URL is normalised the WHATWG way (dot segments, `%2e`, absolute form)
 * before the router gets it, so `/dispatcher/../api/auth/login` must be judged as `/api/auth/login`.
 */
function pathOf(req: IncomingMessage): string {
  try {
    return new URL(req.url ?? '/', 'http://device-entry.invalid').pathname;
  } catch {
    return '';
  }
}

/** What `vibench status` shows about a listener: where, whether it listens, and why not. */
export interface ListenerState {
  host: string;
  port: number;
  listening: boolean;
  /** The system's code (EADDRNOTAVAIL, EADDRINUSE, …) of the last failed attempt; null while listening. */
  error: string | null;
}

/**
 * Keeps an optional entrance listening without holding up the Server: at login the tailnet address it is
 * bound to may not exist yet, and a port may be held for a while. A failed attempt is logged and tried again after
 * retryMs; everything on this Mac works meanwhile.
 */
export class EntryListener {
  private readonly name: string;
  readonly server: Server | HttpsServer;
  private readonly bind: string;
  private readonly port: number;
  private readonly retryMs: number;
  private readonly logger: Logger;
  private error: string | null = null;
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(
    server: Server | HttpsServer,
    options: { name: string; bind: string; port: number; retryMs: number; logger: Logger },
  ) {
    this.server = server;
    this.name = options.name;
    this.bind = options.bind;
    this.port = options.port;
    this.retryMs = options.retryMs;
    this.logger = options.logger;
  }

  /** Resolves after the first attempt, whatever its outcome. */
  start(): Promise<void> {
    return this.attempt();
  }

  state(): ListenerState {
    const address = this.server.address() as AddressInfo | null;
    if (address) return { host: address.address, port: address.port, listening: true, error: null };
    return { host: this.bind, port: this.port, listening: false, error: this.error };
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }

  private attempt(): Promise<void> {
    return new Promise((resolve) => {
      const failed = (error: NodeJS.ErrnoException) => {
        this.server.off('listening', listening);
        this.error = listenErrorCode(error, this.bind);
        this.logger.warn(this.name + ' entrance is not listening, trying again', {
          bind: this.bind,
          port: this.port,
          error: this.error,
          retryMs: this.retryMs,
        });
        if (!this.closed) this.timer = setTimeout(() => void this.attempt(), this.retryMs);
        resolve();
      };
      const listening = () => {
        this.server.off('error', failed);
        this.error = null;
        this.logger.info(this.name + ' entrance is listening', {
          bind: this.bind,
          port: (this.server.address() as AddressInfo).port,
        });
        resolve();
      };
      this.server.once('error', failed);
      this.server.once('listening', listening);
      this.server.listen(this.port, this.bind);
    });
  }
}
