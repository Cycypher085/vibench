import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NO_SHELL, type ShellManifest } from '../src/lib/shell-protocol.ts';
import { OfflineShell, type ShellCacheStorage, type ShellRequest } from '../sw/shell.ts';

// The hosted page's offline shell in its service worker (kb/plans/2026-11-05-hosted-offline-shell.md
// 「service worker」): installing keeps every page file of its build, each checked against the
// manifest's SHA-256, or nothing; the page's navigations are answered from the kept index.html without
// waiting for the network; the files from the kept builds, this one first; older builds than the one
// before are dropped. An install cut short (the browser ended the worker) leaves part of a cache behind,
// with no chance to clean up: it is not a build, neither read from nor kept in place of the build before
// (kb/reviews/2026-11-06-hosted-offline-shell-review.md 发现 2). The build before is the one whose worker
// took over last before this one, not the cache made last: a rollback reuses an old cache, and a build
// installed whole may never take over (the review's 修复复核 3, 4).

const ORIGIN = 'https://app.vibench.dev';

const sha256 = (body: string) => createHash('sha256').update(body).digest('hex');

/** A build's page files, as the static site has them. */
function build(
  name: string,
  files: Record<string, string>,
): { manifest: ShellManifest; files: Record<string, string> } {
  const digests = Object.fromEntries(Object.entries(files).map(([path, body]) => [path, sha256(body)]));
  return { manifest: { cache: `vibench-shell-${name}-0123456789ab`, files: digests }, files };
}

const A = build('a', {
  'index.html': '<html>a</html>',
  'assets/index-aaaaaaaa.js': 'code a',
  'assets/IssuePage-aaaaaaaa.js': 'issue page a',
  'manifest.webmanifest': '{"v":"a"}',
  'icons/icon-192.png': 'png',
});

const B = build('b', {
  'index.html': '<html>b</html>',
  'assets/index-bbbbbbbb.js': 'code b',
  'manifest.webmanifest': '{"v":"b"}',
  'icons/icon-192.png': 'png',
});

/** Cache Storage in memory: caches in the order they were made, each a map of URL to a stored answer. */
function memoryCaches(): ShellCacheStorage & { held: Map<string, Map<string, { body: string; type: string }>> } {
  const held = new Map<string, Map<string, { body: string; type: string }>>();
  const answer = (stored: { body: string; type: string }) =>
    new Response(stored.body, { headers: { 'Content-Type': stored.type } });
  return {
    held,
    open: async (name) => {
      if (!held.has(name)) held.set(name, new Map());
      const cache = held.get(name)!;
      return {
        put: async (url, response) => {
          cache.set(url, { body: await response.text(), type: response.headers.get('Content-Type') ?? '' });
        },
      };
    },
    keys: async () => [...held.keys()],
    delete: async (name) => held.delete(name),
    match: async (url, options) => {
      const names = options?.cacheName ? [options.cacheName] : [...held.keys()];
      for (const name of names) {
        const stored = held.get(name)?.get(url);
        if (stored) return answer(stored);
      }
      return undefined;
    },
  };
}

type Fault = 'network' | 404 | 'wrong' | 'hang';

/** The static site: what it has now, and what goes wrong for which path. Every request is recorded. */
function staticSite(files: Record<string, string>, faults: Record<string, Fault> = {}) {
  const asked: string[] = [];
  const aborted: string[] = [];
  const fetch = async (input: string | ShellRequest, init?: { signal?: AbortSignal }): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    asked.push(url.pathname);
    const path = url.pathname.slice(1);
    const fault = faults[path];
    if (fault === 'network') throw new TypeError('Failed to fetch');
    if (fault === 404) return new Response('not found', { status: 404 });
    if (fault === 'hang') {
      return new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => {
          aborted.push(url.pathname);
          reject(new DOMException('aborted', 'AbortError'));
        }),
      );
    }
    const body = files[path] ?? files['index.html'];
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(fault === 'wrong' ? `${body} (another release)` : body, {
      headers: { 'Content-Type': path.endsWith('.js') ? 'text/javascript' : 'text/html' },
    });
  };
  return { fetch, asked, aborted };
}

function shell(of: { manifest: ShellManifest }, caches = memoryCaches(), site = staticSite({})) {
  return { shell: new OfflineShell(of.manifest, { caches, fetch: site.fetch, origin: ORIGIN }), caches, site };
}

/** A build released and opened: its worker installs it from the site and takes over. */
async function serve(of: { manifest: ShellManifest; files: Record<string, string> }, caches: ReturnType<typeof memoryCaches>) {
  const { shell: served } = shell(of, caches, staticSite(of.files));
  await served.install();
  await served.takeOver();
  return served;
}

/**
 * Installs `of` until every file but `stalled` is in, and leaves it there, as the browser does when it
 * ends an installing worker: nothing of the install runs after.
 */
async function cutShort(
  of: { manifest: ShellManifest; files: Record<string, string> },
  caches: ReturnType<typeof memoryCaches>,
  stalled: string,
) {
  const site = staticSite(of.files, { [stalled]: 'hang' });
  void shell(of, caches, site).shell.install();
  await expect.poll(() => site.asked.length).toBe(Object.keys(of.files).length);
  // What was fetched is kept by now.
  await new Promise((resolve) => setTimeout(resolve, 10));
}

const navigate = (path: string): ShellRequest => ({ url: ORIGIN + path, method: 'GET', mode: 'navigate' });

it('等待期间不下载、不动旧缓存，放行后安装；首次安装不查记录', async () => {
  const caches = memoryCaches();
  const a = await serve(A, caches);
  const { shell: b, site } = shell(B, caches, staticSite(B.files));
  const page = { apiVersion: 1, tunnelVersion: 1 };
  const mine = { ...page, apiVersion: 2 };
  const record = { schema: 1 as const, hostId: 'rh_' + 'a'.repeat(43), page, host: page, at: 100 };
  const options = { active: true, mine, now: () => 100, read: async () => record };
  await expect(b.install(options)).rejects.toThrow('waiting');
  expect(site.asked).toEqual([]);
  expect(await caches.keys()).toEqual([A.manifest.cache]);
  expect(await (await a.respond(navigate('/')))?.text()).toBe('<html>a</html>');
  await b.install({ ...options, read: async () => ({ ...record, host: mine }) });
  await b.takeOver();
  expect(await (await b.respond(navigate('/')))?.text()).toBe('<html>b</html>');
  await shell(B, memoryCaches(), staticSite(B.files)).shell.install({ ...options, active: false });
});
const get = (path: string): ShellRequest => ({ url: ORIGIN + path, method: 'GET', mode: 'cors' });

describe('装入：按清单下载、核对 SHA-256，全部成功才算装好', () => {
  it('每个文件存进以这个构建命名的缓存，内容就是清单里的那份', async () => {
    const { shell: a, caches, site } = shell(A, memoryCaches(), staticSite(A.files));

    await a.install();

    const kept = caches.held.get(A.manifest.cache)!;
    expect([...kept.keys()].toSorted()).toEqual(
      Object.keys(A.files)
        .map((path) => `${ORIGIN}/${path}`)
        .toSorted(),
    );
    expect(kept.get(`${ORIGIN}/index.html`)?.body).toBe('<html>a</html>');
    expect(kept.get(`${ORIGIN}/index.html`)?.type).toBe('text/html');
    expect(site.asked.toSorted()).toEqual(
      Object.keys(A.files)
        .map((path) => `/${path}`)
        .toSorted(),
    );
  });

  it.each([
    ['断网', 'network'],
    ['静态站回 404', 404],
    ['内容和清单对不上（发布到一半，混进了下一次的文件）', 'wrong'],
  ] as const)('%s：装入失败，这次的缓存整个删掉', async (_name, fault) => {
    const { shell: a, caches } = shell(
      A,
      memoryCaches(),
      staticSite(A.files, { 'assets/IssuePage-aaaaaaaa.js': fault }),
    );

    await expect(a.install()).rejects.toThrow();

    expect(caches.held.has(A.manifest.cache)).toBe(false);
  });

  it('一个失败后其余还没下完的取消，不等它们', async () => {
    const site = staticSite(A.files, { 'assets/index-aaaaaaaa.js': 'hang', 'icons/icon-192.png': 404 });
    const { shell: a, caches } = shell(A, memoryCaches(), site);

    await expect(a.install()).rejects.toThrow();

    expect(site.aborted).toEqual(['/assets/index-aaaaaaaa.js']);
    expect(caches.held.has(A.manifest.cache)).toBe(false);
  });

  it('装到一半时缓存里没有 index.html：它等别的文件都存好了才存，有它的缓存才是装完整的', async () => {
    const caches = memoryCaches();

    await cutShort(A, caches, 'assets/IssuePage-aaaaaaaa.js');

    const kept = [...caches.held.get(A.manifest.cache)!.keys()].toSorted();
    expect(kept).toEqual(
      ['assets/index-aaaaaaaa.js', 'icons/icon-192.png', 'manifest.webmanifest'].map((path) => `${ORIGIN}/${path}`),
    );
  });

  it('上一次装到一半（iOS 中途结束了 worker）留下的不算：重装时照样全部下载核对', async () => {
    const caches = memoryCaches();
    // Cut short with no chance to clean up: one file in, and it is not even this build's.
    await (await caches.open(A.manifest.cache)).put(`${ORIGIN}/assets/index-aaaaaaaa.js`, new Response('half'));
    const site = staticSite(A.files);

    await shell(A, caches, site).shell.install();

    expect(site.asked).toHaveLength(Object.keys(A.files).length);
    expect(caches.held.get(A.manifest.cache)?.size).toBe(Object.keys(A.files).length);
    expect(caches.held.get(A.manifest.cache)?.get(`${ORIGIN}/assets/index-aaaaaaaa.js`)?.body).toBe('code a');
  });

  it('同名的缓存已经装完整（回滚到还留着的构建）：原样留着、照常可用，不删也不重新下载', async () => {
    const caches = memoryCaches();
    await shell(A, caches, staticSite(A.files)).shell.install();
    // The site cannot be reached now: a reinstall that dropped the cache first would lose it.
    const site = staticSite(A.files, { 'index.html': 'network', 'assets/IssuePage-aaaaaaaa.js': 'network' });

    await shell(A, caches, site).shell.install();

    expect(site.asked).toEqual([]);
    expect(caches.held.get(A.manifest.cache)?.size).toBe(Object.keys(A.files).length);
    const { shell: a } = shell(A, caches, site);
    expect(await (await a.respond(get('/assets/IssuePage-aaaaaaaa.js')))?.text()).toBe('issue page a');
    expect(await (await a.respond(navigate('/')))?.text()).toBe('<html>a</html>');
  });

  it('没有外壳（本机页面、开发）：什么都不下载，不建缓存', async () => {
    const { shell: none, caches, site } = shell({ manifest: NO_SHELL }, memoryCaches(), staticSite(A.files));

    await none.install();

    expect(site.asked).toEqual([]);
    expect(caches.held.size).toBe(0);
  });
});

describe('回答请求', () => {
  /** The builds released one after another, each opened: the last one serves now. */
  async function installed(...builds: Array<{ manifest: ShellManifest; files: Record<string, string> }>) {
    const caches = memoryCaches();
    for (const each of builds) await serve(each, caches);
    return caches;
  }

  it('页面的导航（首页、深链接、/probe、通知的入口）都回缓存里这个构建的 index.html，不走网络', async () => {
    const caches = await installed(A);
    const site = staticSite(B.files);
    const { shell: a } = shell(A, caches, site);

    for (const path of ['/', '/issues/iss_01/sessions?session=ses_1', '/probe', '/notification?x=1', '/account/cli/authorize?code=ABCD-EFGH']) {
      const answer = await a.respond(navigate(path));
      expect(await answer?.text(), path).toBe('<html>a</html>');
    }
    expect(site.asked).toEqual([]);
  });

  it('缓存里没有 index.html（被系统清掉）：导航走网络', async () => {
    const site = staticSite(B.files);
    const { shell: a } = shell(A, memoryCaches(), site);

    expect(await (await a.respond(navigate('/')))?.text()).toBe('<html>b</html>');
    expect(site.asked).toEqual(['/']);
  });

  it('清单里的文件先查本构建的缓存，再查上一代的；都没有才走网络', async () => {
    const caches = await installed(A, B);
    const site = staticSite({ 'assets/Later-cccccccc.js': 'later' });
    const { shell: b } = shell(B, caches, site);

    // This build's own, though the build before has a file of the same name.
    expect(await (await b.respond(get('/manifest.webmanifest')))?.text()).toBe('{"v":"b"}');
    // A page of the build before, taken over by this worker, loads its own chunk.
    expect(await (await b.respond(get('/assets/IssuePage-aaaaaaaa.js')))?.text()).toBe('issue page a');
    expect(site.asked).toEqual([]);
    // Neither has it.
    expect(await (await b.respond(get('/assets/Later-cccccccc.js')))?.text()).toBe('later');
    expect(site.asked).toEqual(['/assets/Later-cccccccc.js']);
  });

  it.each([
    ['没装完', (caches: ReturnType<typeof memoryCaches>) => cutShort(B, caches, 'icons/icon-192.png')],
    ['装完整了但没接管过', (caches: ReturnType<typeof memoryCaches>) => shell(B, caches, staticSite(B.files)).shell.install()],
  ])('%s的缓存不算一代：不从它取文件', async (_name, leave) => {
    const caches = await installed(A);
    await leave(caches);
    const site = staticSite({ 'assets/index-bbbbbbbb.js': 'code b from the site' });
    const { shell: a } = shell(A, caches, site);

    expect(await (await a.respond(get('/assets/index-bbbbbbbb.js')))?.text()).toBe('code b from the site');
    expect(site.asked).toEqual(['/assets/index-bbbbbbbb.js']);
  });

  it('导航到清单里的文件（manifest）回那个文件，不回页面', async () => {
    const { shell: a } = shell(A, await installed(A));

    expect(await (await a.respond(navigate('/manifest.webmanifest')))?.text()).toBe('{"v":"a"}');
  });

  it.each([
    ['别的源', { url: 'https://relay.vibench.dev/x', method: 'GET', mode: 'cors' }],
    ['不是 GET', { url: `${ORIGIN}/`, method: 'POST', mode: 'navigate' }],
    ['产物下载', navigate('/__download/dl_1')],
    ['属于主机的路径', navigate('/api/version')],
    ['主机的命令行下载', navigate('/cli/download')],
    ['build.json', navigate('/build.json')],
    ['sw.js', get('/sw.js')],
    ['第三方许可', navigate('/third-party-licenses.md')],
    ['不在清单里的请求', get('/robots.txt')],
  ] as const)('不接管：%s', async (_name, request) => {
    const { shell: a } = shell(A, await installed(A));

    expect(a.respond(request)).toBeUndefined();
  });

  it('没有外壳：什么都不接管', async () => {
    const { shell: none } = shell({ manifest: NO_SHELL }, await installed(A));

    expect(none.respond(navigate('/'))).toBeUndefined();
    expect(none.respond(get('/assets/index-aaaaaaaa.js'))).toBeUndefined();
  });
});

describe('接管：上一代按接管的先后认，清理旧缓存', () => {
  const C = build('c', { 'index.html': '<html>c</html>' });
  const D = build('d', { 'index.html': '<html>d</html>' });

  /** The site has only `of`'s files now: the chunks of the builds before are not on it any more. */
  const install = async (of: { manifest: ShellManifest; files: Record<string, string> }, caches: ReturnType<typeof memoryCaches>) => {
    const site = staticSite(of.files);
    const { shell: installing } = shell(of, caches, site);
    await installing.install();
    return { shell: installing, site };
  };

  /** A's chunk, as a page of A asks for it: from the shell, not the site. */
  async function expectAChunk(served: OfflineShell, site: { asked: string[] }) {
    const chunk = await served.respond(get('/assets/IssuePage-aaaaaaaa.js'));
    expect(chunk?.status).toBe(200);
    expect(await chunk?.text()).toBe('issue page a');
    expect(site.asked).not.toContain('/assets/IssuePage-aaaaaaaa.js');
  }

  it('留下这个构建和上一代，更早的删掉；别的缓存不碰', async () => {
    const caches = memoryCaches();
    await caches.open('someone-else');

    for (const each of [A, B, C]) await serve(each, caches);

    expect([...caches.held.keys()]).toEqual(['someone-else', B.manifest.cache, C.manifest.cache]);
  });

  it('A 正在用、B 装到一半被结束、C 装好接管：留下 A 和 C、删掉 B，A 的页面照常从缓存取到自己的代码块', async () => {
    const caches = memoryCaches();
    await serve(A, caches);
    await cutShort(B, caches, 'icons/icon-192.png');
    const { shell: c, site } = await install(C, caches);

    await c.takeOver();

    expect([...caches.held.keys()]).toEqual([A.manifest.cache, C.manifest.cache]);
    await expectAChunk(c, site);
  });

  it('A 正在用、B 装完整但没接管就被结束、C 装好接管：留下 A 和 C、删掉 B，A 的代码块照常取到', async () => {
    const caches = memoryCaches();
    await serve(A, caches);
    // Installed whole, then ended before it took over: it never served a page.
    await install(B, caches);
    const { shell: c, site } = await install(C, caches);

    await c.takeOver();

    expect([...caches.held.keys()]).toEqual([A.manifest.cache, C.manifest.cache]);
    await expectAChunk(c, site);
  });

  it('发布 C、回滚到 A、打开 A 的新页面、再发布 B：上一代是回滚后在用的 A，不是更晚建的 C；A 的页面照常取到没取过的代码块', async () => {
    const caches = memoryCaches();
    await serve(A, caches);
    await serve(C, caches);
    // Rolled back: A's cache is kept whole still, so A's worker takes over again without fetching a thing.
    const back = await serve(A, caches);
    expect([...caches.held.keys()]).toEqual([A.manifest.cache, C.manifest.cache]);
    expect(await (await back.respond(navigate('/')))?.text()).toBe('<html>a</html>');
    const { shell: b, site } = await install(B, caches);

    await b.takeOver();

    expect([...caches.held.keys()]).toEqual([A.manifest.cache, B.manifest.cache]);
    await expectAChunk(b, site);
  });

  it('中断留下的几个缓存都删掉，上一代留下', async () => {
    const caches = memoryCaches();
    await serve(A, caches);
    await cutShort(B, caches, 'icons/icon-192.png');
    await cutShort(C, caches, 'index.html');

    await serve(D, caches);

    expect([...caches.held.keys()]).toEqual([A.manifest.cache, D.manifest.cache]);
  });

  it.each([
    ['正在装入（还没装完）', (caches: ReturnType<typeof memoryCaches>) => cutShort(D, caches, 'index.html')],
    ['已经装好、还没接管', (caches: ReturnType<typeof memoryCaches>) => install(D, caches)],
  ])('C 接管时更新的构建%s（最新建的缓存）：它、C 和上一代 B 都留下', async (_name, leave) => {
    const caches = memoryCaches();
    for (const each of [A, B]) await serve(each, caches);
    const { shell: c } = await install(C, caches);
    await leave(caches);

    await c.takeOver();

    expect([...caches.held.keys()]).toEqual([B.manifest.cache, C.manifest.cache, D.manifest.cache]);
  });

  it('没有外壳：不删任何缓存', async () => {
    const caches = memoryCaches();
    await serve(A, caches);

    await shell({ manifest: NO_SHELL }, caches).shell.takeOver();

    expect([...caches.held.keys()]).toEqual([A.manifest.cache]);
  });
});
