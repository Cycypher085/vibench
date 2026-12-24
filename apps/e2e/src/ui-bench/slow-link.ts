// A phone's connection to a Server on this Mac: a SOCKS proxy that passes everything on late and no faster than the
// connection carries. A proxy, because the Server answers only to its own address and port; and SOCKS, because the
// requests stay as the page sent them. Chromium can emulate one itself, but what its `latency` adds is not what it is
// given (150 made a request take 200 to 300 ms), and it differs between versions; Node's timers are exact.
import { once } from 'node:events';
import { type AddressInfo, type Socket, connect, createServer } from 'node:net';

export interface Link {
  /** One way, in milliseconds. Opening a connection takes no round trip of its own. */
  delayMs: number;
  /** Bytes per second to the page and from it, shared by all its connections. */
  down: number;
  up: number;
}

export interface SlowLink {
  /** For the browser context's `proxy`. */
  url: string;
  /** Passes everything on at once from now on, or late again. Only while nothing is on its way. */
  slow: boolean;
  close(): Promise<void>;
}

type Lane = (bytes: number, arrive: () => void) => void;

/** Whatever address a connection asks for, it gets `target`, a port of this Mac. */
export async function slowLink(target: number, { delayMs, down, up }: Link): Promise<SlowLink> {
  let slow = true;
  const open = new Set<Socket>();
  const keep = (socket: Socket) => {
    open.add(socket);
    socket.setNoDelay(true);
    socket.on('close', () => open.delete(socket));
  };
  const [slowUp, slowDown] = [lane(up, delayMs), lane(down, delayMs)];
  const toServer: Lane = (bytes, arrive) => (slow ? slowUp(bytes, arrive) : arrive());
  const toPage: Lane = (bytes, arrive) => (slow ? slowDown(bytes, arrive) : arrive());
  const join = (page: Socket) => {
    const upstream = connect({ port: target, host: '127.0.0.1', allowHalfOpen: true });
    keep(upstream);
    for (const [from, to, send] of [
      [page, upstream, toServer],
      [upstream, page, toPage],
    ] as const) {
      from.on('data', (data) => send(data.length, () => to.write(data)));
      from.on('end', () => send(0, () => to.end()));
      from.on('close', () => send(0, () => to.end()));
      // A broken connection ends the other half; there is nothing more to say about it.
      from.on('error', () => to.destroy());
    }
  };
  // Either side may be done sending while the other's answer is still on its way.
  const server = createServer({ allowHalfOpen: true }, (page) => {
    keep(page);
    greet(page).then(
      () => join(page),
      () => page.destroy(),
    );
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `socks5://127.0.0.1:${(server.address() as AddressInfo).port}`,
    get slow() {
      return slow;
    },
    set slow(on) {
      slow = on;
    },
    close: async () => {
      const closed = new Promise<void>((done) => server.close(() => done()));
      for (const socket of open) socket.destroy();
      await closed;
    },
  };
}

/** SOCKS 5 without a login: its greeting, then what it wants to be connected to. The client waits for each answer. */
async function greet(page: Socket): Promise<void> {
  await once(page, 'data');
  page.write(Buffer.from([5, 0]));
  await once(page, 'data');
  page.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
}

/** One direction: what is sent leaves after what was sent before it, at the connection's rate, and then travels. */
export function lane(rate: number, delayMs: number): Lane {
  const travelling: { at: number; arrive: () => void }[] = [];
  let freeAt = 0;
  const wait = () => setTimeout(deliver, Math.ceil(travelling[0]!.at - performance.now()));
  const deliver = () => {
    while (travelling.length && travelling[0]!.at <= performance.now()) travelling.shift()!.arrive();
    if (travelling.length) wait();
  };
  return (bytes, arrive) => {
    freeAt = Math.max(performance.now(), freeAt) + (bytes / rate) * 1000;
    if (travelling.push({ at: freeAt + delayMs, arrive }) === 1) wait();
  };
}
