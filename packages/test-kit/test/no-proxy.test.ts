// Runs under Vitest and under bun test: both must pass.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';
import { withLoopback } from '../src/no-proxy.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('withLoopback', () => {
  it('adds the loopback hosts to an empty or missing value', () => {
    expect(withLoopback(undefined)).toBe('127.0.0.1,localhost');
    expect(withLoopback('')).toBe('127.0.0.1,localhost');
  });

  it('keeps what was there and appends only what is missing', () => {
    expect(withLoopback('example.com')).toBe('example.com,127.0.0.1,localhost');
    expect(withLoopback('localhost,.corp')).toBe('localhost,.corp,127.0.0.1');
    expect(withLoopback(' a.test , 127.0.0.1 ')).toBe('a.test,127.0.0.1,localhost');
  });

  it('changes nothing the second time', () => {
    for (const value of [undefined, 'x', 'localhost', '127.0.0.1,localhost,y']) {
      const once = withLoopback(value);
      expect(withLoopback(once)).toBe(once);
    }
  });

  // What the preload is for: on Bun, fetch to 127.0.0.1 goes through HTTP_PROXY unless NO_PROXY lists it.
  it('lets fetch reach 127.0.0.1 with a dead HTTP_PROXY set', async () => {
    const server = createServer((_request, response) => response.end('ok'));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      vi.stubEnv('HTTP_PROXY', 'http://127.0.0.1:9');
      vi.stubEnv('NO_PROXY', withLoopback(undefined));
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
      expect(await response.text()).toBe('ok');
    } finally {
      server.close();
    }
  });
});
