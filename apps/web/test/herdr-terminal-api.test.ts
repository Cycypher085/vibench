import { expect, it, vi } from 'vitest';
import { createApiClient } from '../src/lib/api/client.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { world } from '../src/storybook/fixtures.ts';
import { withVersionQuery } from '../src/lib/connection/versions.ts';

it('终端输入、坐标、尺寸和接管使用 HTTP 契约；离开使用 keepalive DELETE', async () => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));
  const api = createApiClient({ fetch });
  await api.herdrTerminalInput('v:1', { text: '\x1b[200~  中文\n第二行 \x1b[201~', submit: true });
  await api.herdrTerminalMouse('v:1', { action: 'down', button: 'left', column: 0, row: 2 });
  await api.herdrTerminalScroll('v:1', { direction: 'up', steps: 12, column: 0, row: 2 });
  await api.herdrTerminalSize('v:1', { cols: 62, rows: 30 });
  await api.herdrTerminalTakeover('v:1');
  await api.herdrTerminalRelease('v:1');
  expect(
    fetch.mock.calls.map(([url, init]) => [url, init?.method, init?.body && JSON.parse(String(init.body))]),
  ).toEqual([
    ['/api/herdr/terminal/v%3A1/input', 'POST', { text: '\x1b[200~  中文\n第二行 \x1b[201~', submit: true }],
    ['/api/herdr/terminal/v%3A1/mouse', 'POST', { action: 'down', button: 'left', column: 0, row: 2 }],
    ['/api/herdr/terminal/v%3A1/scroll', 'POST', { direction: 'up', steps: 12, column: 0, row: 2 }],
    ['/api/herdr/terminal/v%3A1/size', 'POST', { cols: 62, rows: 30 }],
    ['/api/herdr/terminal/v%3A1/takeover', 'POST', {}],
    ['/api/herdr/terminal/v%3A1', 'DELETE', undefined],
  ]);
  expect(fetch.mock.calls.at(-1)![1]?.keepalive).toBe(true);
});

it('终端故事 reset 关闭旧流、取消帧和 ping、清空记录', async () => {
  vi.useFakeTimers();
  const server = new FakeServer(world());
  const source = server.terminals.createEventSource(
    withVersionQuery('/api/herdr/terminal/stream?device=dsp_1&pane=p1&cols=62&rows=20'),
  );
  const events: unknown[] = [];
  source.onmessage = (event) => events.push(JSON.parse(event.data));
  await vi.advanceTimersByTimeAsync(50);
  expect(events).toHaveLength(1);
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  server.reset(world());
  expect(source.readyState).toBe(2);
  expect(vi.getTimerCount()).toBe(0);
  expect(server.terminals.received).toEqual([]);
  expect(server.terminals.urls).toEqual([]);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(events).toHaveLength(1);
  vi.useRealTimers();
});
