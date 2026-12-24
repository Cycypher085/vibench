import { globSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The Mac's page opened at http://<LAN address> is not a secure context: the browser leaves out
// crypto.randomUUID, navigator.clipboard, the service worker and Web Push (kb/plans/2026-12-22-lan-access.md
// 「非安全上下文下的功能」). dev and live run on localhost or HTTPS, where all of them exist, so these tests
// take them away. What needs a real browser is in insecure-context.test.tsx.

beforeEach(() => {
  // What such a page has left of `crypto`.
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('没有 crypto.randomUUID：钉住表单和 ＋ 新建都能暂存，每个 id 不同', async () => {
  const { createFormDock } = await import('../src/features/form-dock/dock-store.ts');
  const { createDraftHandle } = await import('../src/features/form-dock/draft-handle.ts');
  const { seedDraft } = await import('../src/lib/form-dock.ts');
  const values = new Map<string, string>();
  const dock = createFormDock(() => ({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  }));
  dock.start('local');
  const pinned = dock.pin({ projectId: 'p', handle: createDraftHandle(seedDraft()) });
  const composed = dock.compose('p', null);
  expect(pinned).not.toBe(composed);
  expect(dock.get().entries.map((entry) => entry.id)).toEqual([composed, pinned]);
  dock.clear();
});

it('没有 crypto.randomUUID：加进来的附件各有自己的 key，上传照常开始', async () => {
  const { attachmentDraft } = await import('../src/features/attachments/use-attachment-draft.ts');
  type Items = Parameters<typeof attachmentDraft>[0];
  const { api } = await import('../src/app/runtime.ts');
  const upload = vi.spyOn(api, 'uploadAttachment').mockReturnValue(new Promise(() => undefined));
  let items: Items = [];
  const store = {
    get: () => items,
    set: (change: (current: Items[number][]) => Items) => {
      items = change([...items]);
    },
  };
  const added = attachmentDraft(items, store).add([new File(['a'], 'a.txt'), new File(['b'], 'b.txt')]);
  expect(added).toEqual({ names: ['a.txt', 'b.txt'], refused: [] });
  expect(new Set(items.map((item) => item.key)).size).toBe(2);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
});

it('没有 service worker：启动时不注册，也不报错', async () => {
  const page = Object.assign(new EventTarget(), {
    location: { search: '', pathname: '/' },
    matchMedia: () => ({ matches: true }),
    localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  });
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  // Its own handle would keep the test process open.
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
  vi.stubGlobal('EventSource', class {});
  const { push, startRuntime } = await import('../src/app/runtime.ts');
  const register = vi.spyOn(push, 'register');
  startRuntime({ kind: 'local' });
  expect(register).not.toHaveBeenCalled();
});

it('本机页面不直接用只在安全上下文里有的接口：复制走 lib/copy-text.ts，本地 id 走 lib/local-id.ts', () => {
  const root = new URL('../', import.meta.url);
  const direct = globSync('src/**/*.{ts,tsx}', { cwd: root })
    // The hosted page is always HTTPS; the stories run on localhost.
    .filter((path) => !/^src\/(hosted|storybook)\/|\.stories\.tsx$|^src\/lib\/copy-text\.ts$/.test(path))
    .flatMap((path) =>
      readFileSync(new URL(path, root), 'utf8')
        .split('\n')
        .flatMap((line, at) =>
          /navigator\.clipboard|randomUUID/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line) ? [`${path}:${at + 1}`] : [],
        ),
    );
  expect(direct).toEqual([]);
});
