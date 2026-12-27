import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from '@vibench/test-kit';
import type { Logger } from '../src/logger.ts';
import { Connector, refusalDelay, pageRelayInterval, pageRefusalWait } from '../src/relay/connector.ts';
import { HostRelay } from '../src/relay/host.ts';
import type { DispatchTunnel } from '../src/relay/ingress.ts';
import type { StreamRegistry } from '../src/relay/streams.ts';
import { startTestServer } from './support/harness.ts';
import { joinedHost } from './support/host.ts';

// A relay that refuses the upgrade: the status goes to the log (server-on-bun M9). Bun's WebSocket shows only the
// close code 1002, so it is read from `unexpected-response`. What the user sees stays `relay_unreachable`.

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function refusingRelay(status = 403) {
  let attempts = 0;
  const server = createServer();
  server.on('upgrade', (_, socket) => {
    attempts++;
    socket.on('error', () => {});
    socket.end('HTTP/1.1 ' + status + ' Refused\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`, attempts: () => attempts };
}

function recordingLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

it('被拒的升级记下状态码，状态仍是连不上中转，照常重试', async () => {
  const relay = await refusingRelay();
  const logger = recordingLogger();
  const connector = new Connector(
    {
      schema: 1,
      relayUrl: relay.url,
      hostId: 'rh_' + 'h'.repeat(43),
      credential: 'rc_' + 'c'.repeat(43),
      membership: 'joined',
      enabled: true,
      generation: 1,
    },
    { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' },
    () => {},
    { retryBaseMs: 1, logger },
  );
  cleanups.push(() => connector.stop());

  connector.start();

  await vi.waitFor(() => expect(relay.attempts()).toBeGreaterThanOrEqual(2), { timeout: 4000, interval: 5 });
  expect(logger.warn).toHaveBeenCalledWith('relay refused the connection', { status: 403 });
  expect(connector.status().lastError).toBe('relay_unreachable');
});

it('Server 把自己的日志交给中转连接', async () => {
  const relay = await refusingRelay();
  const logger = recordingLogger();

  await startTestServer({ relayStateDir: joinedHost({ relayUrl: relay.url }) }, undefined, { logger });

  await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledWith('relay refused the connection', { status: 403 }), {
    timeout: 4000,
    interval: 5,
  });
});

it('隧道没带日志时，不盖掉中转自己拿到的日志', async () => {
  const relay = await refusingRelay();
  const logger = recordingLogger();
  const host = new HostRelay(
    joinedHost({ relayUrl: relay.url }),
    { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' },
    { retryBaseMs: 1, logger },
  );
  // The type asks for a logger; this is the case where one is missing all the same.
  host.setTunnelDispatch({} as DispatchTunnel, {} as StreamRegistry, undefined as unknown as Logger);
  cleanups.push(() => host.close());

  await host.start();

  await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledWith('relay refused the connection', { status: 403 }), {
    interval: 5,
  });
});

it('429 only from the real handshake, bounded retry, no revocation', async () => {
  expect(refusalDelay(undefined, 0)).toBe(30000);
  expect(refusalDelay('60', 0.5)).toBe(60000);
  expect(refusalDelay('999999', 1)).toBe(300000);
  expect(refusalDelay('invalid', 1)).toBe(45000);
  const relay = await refusingRelay(429);
  const terminal = vi.fn();
  const connector = new Connector(
    {
      schema: 1, relayUrl: relay.url, hostId: 'rh_' + 'h'.repeat(43),
      credential: 'rc_' + 'c'.repeat(43), membership: 'joined', enabled: true, generation: 1,
    },
    { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' },
    terminal,
    { retryBaseMs: 1 },
  );
  cleanups.push(() => connector.stop());
  connector.start();
  await vi.waitFor(() => expect(connector.status().lastError).toBe('http_429'), {timeout: 4000, interval: 5});
  expect(terminal).not.toHaveBeenCalled();
  expect(relay.attempts()).toBe(1);
});

it('only reduces idle control traffic for the known 60s companion lease', () => {
  expect(pageRelayInterval(20_000, false)).toBe(20_000);
  expect(pageRelayInterval(10_000, true)).toBe(10_000);
  const period = pageRelayInterval(20_000, true);
  expect(86_400_000 / period).toBe(2160);
  expect(period + 19_000).toBeLessThan(60_000);
  expect([1, 2, 3, 4, 5, 50].map(n => pageRefusalWait(30_000, n)))
    .toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000]);
});
