import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';
import { DISPATCHER_WS_PATH } from '@vibench/protocol';
import { afterAll, beforeAll, expect, it, vi } from '@vibench/test-kit';
import type { Config } from '../src/config.ts';
import { type Certificate, testCertificate } from './support/fake-proxy.ts';
import { startTestServer } from './support/harness.ts';

// Whether an upgrade came in over the TLS device entrance decides whether its Dispatcher may be handed the Claude API
// Key (server-on-bun M7): on Bun the request's socket is not an instance of tls.TLSSocket. Only the part that differs
// between the runtimes: what the runtime tells the gateway. The upgrade is sent with node:https because Bun's `ws`
// client takes no `ca`; the entrance's other conditions are claude-provider.test.ts's.

let certificate: Certificate;
beforeAll(() => {
  certificate = testCertificate(['127.0.0.1']);
});
afterAll(() => certificate.remove());

/** The protection the gateway is told for one upgrade request to the device entrance. */
async function protectionOfDeviceUpgrade(tls: boolean): Promise<unknown> {
  const config: Partial<Config> = {
    deviceBind: '127.0.0.1',
    devicePort: 0,
    publicUrl: 'https://device.example.test:4631',
    claudeApiProtectedDeviceEntry: true,
    ...(tls ? { deviceTlsCert: certificate.certPath, deviceTlsKey: certificate.keyPath } : {}),
  };
  const server = await startTestServer(config);
  const told = Promise.withResolvers<unknown>();
  vi.spyOn(server.runtime.gateway, 'handleUpgrade').mockImplementation((_request, socket, _head, protection) => {
    socket.destroy();
    told.resolve(protection ?? 'unprotected');
  });
  const { port } = server.runtime.deviceServer!.address() as AddressInfo;
  const upgrade = (tls ? httpsRequest : httpRequest)({
    host: '127.0.0.1',
    port,
    path: DISPATCHER_WS_PATH,
    ca: certificate.cert,
    headers: {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
    },
  });
  upgrade.on('error', () => {});
  upgrade.end();
  const protection = await told.promise;
  upgrade.destroy();
  await server.close();
  return protection;
}

it('经 HTTPS 子设备入口的升级请求被认成受保护的入口', async () => {
  expect(await protectionOfDeviceUpgrade(true)).toBe('device');
});

it('明文子设备入口的升级请求不算受保护', async () => {
  expect(await protectionOfDeviceUpgrade(false)).toBe('unprotected');
});
