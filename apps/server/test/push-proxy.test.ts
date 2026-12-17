import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from '@vibench/test-kit';
import { type Certificate, fakeProxy, fakeTarget, testCertificate } from './support/fake-proxy.ts';
import { SERVER_DIR } from './support/host.ts';

// Web Push goes through VIBENCH_PUSH_PROXY (server-on-bun M2). The real web-push sends to a fake push service behind
// a fake CONNECT proxy. The child runs on the runtime of the test run: under `bun test` this checks that web-push's
// `proxy` option works on Bun's node:https, that NO_PROXY does not get around it and that the proxy login stays on
// the CONNECT. If it fails there, push.ts has to give web-push an agent of its own (not Bun's fetch, see M1).

let certificate: Certificate;
beforeAll(() => {
  certificate = testCertificate(['push.example.invalid']);
});
afterAll(() => certificate.remove());

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function send(userinfo: string, env: Record<string, string> = {}) {
  const target = await fakeTarget(certificate, (_, response) => {
    response.writeHead(201);
    response.end();
  });
  const proxy = await fakeProxy({ target: target.port });
  cleanups.push(
    () => proxy.close(),
    () => target.close(),
  );
  const child = await new Promise<{ failed: boolean; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      [join('test', 'support', 'send-push.ts'), `http://${userinfo}127.0.0.1:${proxy.port}`],
      {
        cwd: SERVER_DIR,
        env: {
          PATH: process.env.PATH ?? '',
          HOME: process.env.HOME ?? '',
          NODE_EXTRA_CA_CERTS: certificate.certPath,
          ...env,
        },
      },
      (error, _stdout, stderr) => resolve({ failed: error !== null, stderr }),
    );
  });
  expect(child.failed, child.stderr).toBe(false);
  return { proxy, target };
}

describe('Web Push 经代理', () => {
  it.each([
    ['', {}],
    ['，环境里设了 NO_PROXY=*', { NO_PROXY: '*', no_proxy: '*' }],
    ['，环境里设了 NO_PROXY=目标主机', { NO_PROXY: 'push.example.invalid', no_proxy: 'push.example.invalid' }],
  ])('假代理收到 CONNECT，推送经隧道到达%s', async (_label, env) => {
    const { proxy, target } = await send('', env);

    expect(proxy.requests.map((request) => request.line)).toEqual(['CONNECT push.example.invalid:443 HTTP/1.1']);
    expect(target.requests.map((request) => [request.method, request.url])).toEqual([['POST', '/send/fixture']]);
  });

  it('代理带用户名密码：认证只在给代理的 CONNECT 上，推送服务收到的头里没有它', async () => {
    const { proxy, target } = await send('fixture%2Buser:fixture%40password@');

    const basic = `Basic ${Buffer.from('fixture+user:fixture@password').toString('base64')}`;
    expect(proxy.requests.map((request) => request.headers['proxy-authorization'])).toEqual([basic]);
    expect(target.requests).toHaveLength(1);
    expect(target.requests[0]!.headers['proxy-authorization']).toBeUndefined();
    expect(JSON.stringify(target.requests[0]!.headers)).not.toContain(basic.slice('Basic '.length));
  });
});
