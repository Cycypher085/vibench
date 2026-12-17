import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TcpProxy } from '../src/proxy.ts';

describe('临时阻断共享中继', () => {
  let target: Server;
  let proxy: TcpProxy;

  beforeEach(async () => {
    target = createServer((_request, response) => response.end('online'));
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
    proxy = await TcpProxy.start((target.address() as AddressInfo).port);
  });

  afterEach(async () => {
    await proxy.close();
    await new Promise<void>((resolve, reject) => target.close((error) => error ? reject(error) : resolve()));
  });

  async function request(): Promise<string> {
    const response = await fetch(proxy.url, { signal: AbortSignal.timeout(1000) });
    return response.text();
  }

  it('场景等待超时后仍恢复连接，保留原错误，后续场景可以访问服务', async () => {
    expect(await request()).toBe('online');
    const timeout = new Error('claude to run the long command timed out');

    await expect(proxy.withBlocked(async () => {
      await expect(request()).rejects.toThrow();
      throw timeout;
    })).rejects.toBe(timeout);

    expect(await request()).toBe('online');
  });

  it('成功完成后恢复连接并返回场景的观测结果', async () => {
    const result = await proxy.withBlocked(async () => {
      await expect(request()).rejects.toThrow();
      return { lastSeq: 42 };
    });

    expect(result).toEqual({ lastSeq: 42 });
    expect(await request()).toBe('online');
  });
});
