// @vitest-environment jsdom
import { expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClientProvider, QueryClient } from '@tanstack/react-query';
import Mobile from '../src/features/companion/Mobile.tsx';
import { clearConsole } from '../src/features/companion/state.ts';
const mock = vi.hoisted(() => ({ send: vi.fn(), snapshot: vi.fn() }));
vi.mock('@/app/runtime.ts', () => ({
  companionHost: 'fixture',
  api: { companion: mock },
  disconnectHere: vi.fn(),
  hosted: { connection: { state: { status: 'connected' }, watch: () => () => {} } },
}));
vi.mock('@/lib/web-build.ts', () => ({ WEB_BUILD: { appName: '助手' } }));
vi.mock('@/lib/local-id.ts', () => ({ localId: () => crypto.randomUUID().replaceAll('-', '') }));
vi.mock('@vibench/connection/version', () => ({ API_VERSION: 195 }));
vi.mock('../src/features/companion/Art.tsx', () => ({ Art: () => null, useAssets: () => ({}) }));
let client: QueryClient;
afterEach(() => {
  cleanup();
  client.clear();
  clearConsole();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});
async function mount() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  mock.snapshot.mockImplementation(async (target: string) => ({
    target,
    threadId: 't',
    generation: 'g',
    label: '助手',
    runs: [],
    waiting: [],
    models: [{ id: 'fixture-model', calls: [], source: 'local' }],
    observedAt: Date.now(),
  }));
  client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Mobile />
    </QueryClientProvider>,
  );
  await screen.findByText('与 Mac 同步');
}
function write(text: string) {
  fireEvent.change(screen.getByLabelText('发给 助手'), { target: { value: text } });
  fireEvent.click(screen.getByLabelText('发送给 助手'));
}
it('queues offline, sends once on reconnect, checks lost receipt without replay', async () => {
  await mount();
  mock.send.mockRejectedValue(new Error('network'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  write('测试消息');
  expect(screen.getByText('测试消息')).toBeTruthy();
  expect(screen.getByText(/仅存本机/)).toBeTruthy();
  expect(mock.send).not.toHaveBeenCalled();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText(/回执未知/);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() => expect(mock.snapshot.mock.calls.length).toBeGreaterThan(1));
  expect(mock.send).toHaveBeenCalledTimes(1);
});
it('keeps device inventory collapsed until requested', async () => {
  await mount();
  fireEvent.click(screen.getByText('设备'));
  expect(screen.queryByText('fixture-model')).toBeNull();
  fireEvent.click(screen.getByText('Mac · 助手'));
  expect(screen.getByText(/模型与调用/).closest('details')?.open).toBe(false);
});
it('distinguishes acceptance from reply', async () => {
  await mount();
  mock.send.mockImplementation(async (x) => ({ ...x, messageId: x.requestId }));
  write('你好');
  await screen.findByText(/Mac 已收到/);
  expect(mock.send).toHaveBeenCalledTimes(1);
});
it('returns a local message to its original composer and never sends after withdrawal', async () => {
  await mount();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  write('离线内容');
  fireEvent.click(screen.getByText('取回编辑'));
  expect((screen.getByLabelText('发给 助手') as HTMLTextAreaElement).value).toBe('离线内容');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText('与 Mac 同步');
  expect(mock.send).not.toHaveBeenCalled();
});
it('does not dispatch stale queued text into a replacement topic', async () => {
  await mount();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  write('只发给原话题');
  mock.snapshot.mockImplementation(async () => ({
    target: 'assistant',
    threadId: 't',
    generation: 'new',
    runs: [],
    waiting: [],
    models: [],
  }));
  fireEvent.click(screen.getByLabelText('刷新连接'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText(/会话未确认/);
  expect(mock.send).not.toHaveBeenCalled();
});
it('caps multiline input and follows the visible keyboard area', async () => {
  const view = Object.assign(new EventTarget(), { height: 390, scale: 1, offsetTop: 37 });
  vi.stubGlobal('visualViewport', view);
  await mount();
  const box = screen.getByLabelText('发给 助手') as HTMLTextAreaElement;
  Object.defineProperty(box, 'scrollHeight', { value: 700 });
  fireEvent.change(box, { target: { value: '一行\n'.repeat(30) } });
  expect(box.style.height).toBe('110px');
  const root = box.closest<HTMLElement>('.mb-console')!;
  expect(root.style.top).toBe('37px');
  expect(root.style.getPropertyValue('--visible-height')).toBe('390px');
  expect(root.classList.contains('keyboard')).toBe(true);
});
