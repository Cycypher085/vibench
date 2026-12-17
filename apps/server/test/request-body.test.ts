import type { TunnelRequest } from '@vibench/connection/tunnel';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { describe, expect, it } from '@vibench/test-kit';
import { startSession, startTestServer, type TestServer } from './support/harness.ts';
import { hostedServer, registerDevice } from './support/passkeys.ts';
import { emitPlan, exitPlanMode, planVersionPath } from './support/plans.ts';
import { TunnelClient } from './support/tunnel-client.ts';

// Security review #3: a request body is read a chunk at a time and never past its cap, at both
// entrances; going over it is 413 request_too_large. Without a login only the login, pairing and
// passkey routes read a body (64 KiB); with one, a body may carry what fits in one Dispatcher frame.

const KIB = 1024;
const ANONYMOUS = 64 * KIB;
const AUTHENTICATED = 16 * KIB * KIB;

/** A JSON object of exactly `bytes` bytes: `{"<field>":"aaa…"}`. */
function sized(field: string, bytes: number, extra = ''): string {
  const shell = `{${extra}"${field}":""}`.length;
  return `{${extra}"${field}":"${'a'.repeat(bytes - shell)}"}`;
}

/** An endless JSON body, served one chunk per pull; counts what the reader took. */
function endless(chunk = 16 * KIB) {
  const taken = { bytes: 0 };
  const filler = new TextEncoder().encode('a'.repeat(chunk));
  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"token":"'));
      },
      pull(controller) {
        // Ends after 8 MiB so that a reader with no cap finishes, too.
        if (taken.bytes >= 8 * KIB * KIB) return controller.close();
        taken.bytes += chunk;
        controller.enqueue(filler);
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, taken };
}

async function local(
  server: TestServer,
  path: string,
  body: string | ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> {
  const response = await fetch(server.url + path, {
    method: 'POST',
    headers: { ...server.anonymous().headers(), 'content-type': 'application/json', ...headers },
    body,
    duplex: 'half',
  } as RequestInit);
  return { status: response.status, body: await response.json() };
}

/** A request on a device channel with a body stream of our own, the way HttpTunnel hands it over. */
async function tunnel(
  server: TestServer,
  device: TunnelClient,
  path: string,
  body: ReadableStream<Uint8Array>,
): Promise<{ status: number; body: any }> {
  const headers: [string, string][] = [['content-type', 'application/json']];
  if (device.cookies.size)
    headers.push(['cookie', [...device.cookies].map(([name, value]) => `${name}=${value}`).join('; ')]);
  const frame: TunnelRequest = {
    kind: 'request',
    id: 1,
    method: 'POST',
    path,
    headers,
    apiVersion: API_VERSION,
    tunnelVersion: TUNNEL_VERSION,
  };
  const response = await server.runtime.tunnel.dispatch(frame, body, new AbortController().signal, device.auth);
  return { status: response.status, body: await response.json() };
}

const tooLarge = { error: { code: 'request_too_large', message: '请求内容超过上限' } };

describe('本机入口', () => {
  it('没登录：64 KiB 以内照常处理，多一个字节就是 413，声明的长度超了也是', async () => {
    const server = await startTestServer();
    const login = (bytes: number) => local(server, '/api/auth/login', sized('password', bytes, '"username":"nobody",'));
    expect((await login(ANONYMOUS)).body.error.code).toBe('invalid_credentials');
    expect(await login(ANONYMOUS + 1)).toEqual({ status: 413, body: tooLarge });
  });

  it('没登录、不带长度的正文：读到上限就停，回 413', async () => {
    const server = await startTestServer();
    const { stream, taken } = endless();
    expect(await local(server, '/api/auth/login', stream)).toEqual({ status: 413, body: tooLarge });
    // What sits in socket buffers between the two ends is not the Server's; it read no further than its cap.
    expect(taken.bytes).toBeLessThan(8 * KIB * KIB);
  });

  it('已登录：1 MiB 照常读完交给校验，超过 16 MiB 是 413', async () => {
    const server = await startTestServer();
    const preset = (bytes: number) =>
      local(server, '/api/agent-presets', sized('model', bytes, '"agent":"claude","modelName":"m","effort":null,'), {
        cookie: server.api.cookie!,
      });
    const read = await preset(KIB * KIB);
    expect([read.status, read.body.error.code]).toEqual([400, 'invalid_request']);
    expect(await preset(AUTHENTICATED + 1)).toEqual({ status: 413, body: tooLarge });
  });

  it('执行 plan 的正文同样有上限', async () => {
    const server = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(server, { planMode: true });
    dispatcher.emitMessage(sessionId, {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: exitPlanMode().toolUseId, name: 'ExitPlanMode', input: {} }] },
    });
    emitPlan(dispatcher, sessionId);
    await dispatcher.waitForAck(sessionId, 3);
    const path = `${await planVersionPath(server, issue.id)}/execute`;
    expect(await local(server, path, sized('deviceId', AUTHENTICATED + 1), { cookie: server.api.cookie! })).toEqual({
      status: 413,
      body: tooLarge,
    });
  });
});

describe('设备通道', () => {
  it('匿名：配对链接的兑换读到 64 KiB 加一块就停，回 413；整个正文从不读进内存', async () => {
    const server = await hostedServer();
    const device = new TunnelClient(server);
    const { stream, taken } = endless();
    expect(await tunnel(server, device, '/api/auth/passkey/link', stream)).toEqual({ status: 413, body: tooLarge });
    expect(taken.bytes).toBeLessThanOrEqual(ANONYMOUS + 16 * KIB);
  });

  it('匿名路由在已登录的通道上仍按 64 KiB；已登录的路由按 16 MiB', async () => {
    const server = await hostedServer();
    const { device } = await registerDevice(server);
    const anonymous = endless();
    expect(await tunnel(server, device, '/api/auth/passkey/link', anonymous.stream)).toEqual({
      status: 413,
      body: tooLarge,
    });
    expect(anonymous.taken.bytes).toBeLessThanOrEqual(ANONYMOUS + 16 * KIB);
    const big = new Response(sized('model', 2 * KIB * KIB, '"agent":"claude","modelName":"m","effort":null,')).body!;
    const read = await tunnel(server, device, '/api/agent-presets', big);
    expect([read.status, read.body.error.code]).toEqual([400, 'invalid_request']);
  });
});
