import { expect, it, vi } from '@vibench/test-kit';
import { API_VERSION, API_VERSION_HEADER, TUNNEL_VERSION } from '@vibench/connection/version';
import { withVersionQuery } from '../../web/src/lib/connection/versions.ts';
import type { Hello } from '@vibench/protocol';
import { loadFixture } from './support/fixtures.ts';
import { startTestServer, waitFor, type TestServer } from './support/harness.ts';
import { hostedServer, registerDevice } from './support/passkeys.ts';

const deviceId = loadFixture<Hello>('hello').dispatcher.id;
const path = `/api/herdr/terminal/stream?device=${deviceId}&pane=p&cols=62&rows=20`;
async function connect(server: TestServer) {
  const status = { state: 'connected', serverVersion: '0.9.5', binaryVersion: '0.9.5' } as const;
  const dispatcher = await server.connectDispatcher({ hello: { herdr: status } });
  dispatcher.emitHerdr({ kind: 'herdr.state', status, workspaces: [], tabs: [], agents: [{
    paneId: 'p', workspaceId: 'w', tabId: 't', agent: 'claude', status: 'working', size: { cols: 120, rows: 40 },
  }] });
  await waitFor(() => server.runtime.herdr.agent(deviceId, 'p'), 'herdr snapshot');
}

const versionedPath = withVersionQuery(path);

async function expectReady(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  const reader = response.body!.getReader();
  try {
    const decoder = new TextDecoder();
    let text = '';
    while (!text.includes('\n\n')) text += decoder.decode((await reader.read()).value, { stream: true });
    expect(JSON.parse(text.split('\n\n')[0]!.slice(6))).toMatchObject({
      type: 'ready',
      viewerId: expect.any(String),
      versions: { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION },
    });
  } finally {
    await reader.cancel();
  }
}

it('本机原生 EventSource 仅带 withVersionQuery 的版本参数即可收到终端 ready', async () => {
  const server = await startTestServer();
  await connect(server);
  await expectReady(await fetch(server.url + versionedPath, { headers: { cookie: server.api.cookie! } }));
});

it('托管终端保留版本 query、请求不加版本头，设备入口从帧字段补头后收到 ready', async () => {
  const server = await hostedServer();
  await connect(server);
  const { device } = await registerDevice(server);
  const dispatch = vi.spyOn(server.runtime.tunnel, 'dispatch');
  await expectReady(await device.request('GET', versionedPath, undefined, [['accept', 'text/event-stream']]));
  const frame = dispatch.mock.calls[0]![0];
  expect(frame.path).toBe(versionedPath);
  expect(frame).toMatchObject({ apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION });
  expect(frame.headers.map(([name]) => name.toLowerCase())).toEqual(['accept', 'cookie']);
});

it.each([
  [path, {}, 428],
  [`${versionedPath}&apiVersion=${API_VERSION}`, {}, 400],
  [withVersionQuery(path, { apiVersion: API_VERSION + 1, tunnelVersion: TUNNEL_VERSION }), {}, 409],
  [versionedPath, { [API_VERSION_HEADER]: String(API_VERSION + 1) }, 400],
  [versionedPath, {}, 401],
] as const)('终端 query 放行仍保留缺失、重复、错版、冲突和登录检查 %#', async (url, headers, status) => {
  const server = await startTestServer();
  const response = await fetch(server.url + url, {
    headers: { ...(status === 401 ? {} : { cookie: server.api.cookie! }), ...headers },
  });
  expect(response.status).toBe(status);
});
