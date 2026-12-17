import { describe, expect, it, vi } from 'vitest';
import { DownloadBroker } from '../sw/download.ts';
import { ApiError, markBodyFailure } from '../src/lib/api/client.ts';
import { Downloads, type DownloadState } from '../src/lib/tunnel/download.ts';
import {
  DOWNLOAD_MESSAGE,
  DOWNLOAD_WINDOW,
  isRegistration,
  safeFilename,
} from '../src/lib/tunnel/download-protocol.ts';

// A hosted page's download through its service worker (tunnel-spec「产物读取与下载」): the page
// (src/lib/tunnel/download.ts) and the worker (sw/download.ts) over a real MessageChannel, the
// browser's download played by reading the worker's Response. The file never sits whole anywhere:
// the page sends only what the worker's credit allows.

const PAGE = 'client-page';

function bytesOf(size: number): Uint8Array {
  return Uint8Array.from({ length: size }, (_, k) => (k * 31 + (k >>> 13)) & 0xff);
}

/** A tunnel's response: the file in 32 KiB chunks, counting how far it was read. */
function tunnelFile(size: number) {
  const data = bytesOf(size);
  let at = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      if (at >= size) return controller.close();
      const chunk = data.slice(at, at + 32 * 1024);
      at += chunk.byteLength;
      controller.enqueue(chunk);
    },
    cancel: () => void (cancelled = true),
  });
  return { response: new Response(body, { status: 200 }), data, read: () => at, cancelled: () => cancelled };
}

function setup(
  options: { generation?: number; ownerGone?: boolean; workerGeneration?: number; noWorker?: boolean } = {},
) {
  const owners = new Set(options.ownerGone ? [] : [PAGE]);
  const broker = new DownloadBroker({
    clients: { get: async (id) => (owners.has(id) ? { id } : undefined) },
    generation: async () => options.workerGeneration ?? options.generation ?? 1,
  });
  const navigations: string[] = [];
  const responses: Response[] = [];
  let open: (url: string, signal: AbortSignal) => Promise<Response> = async () => new Response('x');
  const downloads = new Downloads({
    worker: () =>
      options.noWorker
        ? null
        : {
            postMessage: (message: unknown, transfer: Transferable[]) =>
              broker.register(message, { id: PAGE }, transfer[0] as MessagePort),
          },
    navigate: (url) => {
      navigations.push(url);
      void broker
        .respond(new URL(url, 'https://app.vibench.dev').pathname)
        .then((response) => responses.push(response));
    },
    open: (url, signal) => open(url, signal),
    generation: () => options.generation ?? 1,
    randomId: () => 'ab'.repeat(16),
  });
  return {
    broker,
    downloads,
    navigations,
    responses,
    owners,
    serve: (make: (url: string, signal: AbortSignal) => Promise<Response>) => void (open = make),
  };
}

function settled(handle: { state: DownloadState; watch(listener: () => void): () => void }): Promise<DownloadState> {
  return new Promise((resolve) => {
    const check = () => {
      if (['done', 'failed', 'cancelled'].includes(handle.state.status)) resolve(handle.state);
    };
    handle.watch(check);
    check();
  });
}

async function firstResponse(t: ReturnType<typeof setup>): Promise<Response> {
  await vi.waitFor(() => expect(t.responses).toHaveLength(1));
  return t.responses[0]!;
}

describe('下载', () => {
  it('整个文件按 credit 流过去：附件、文件名净化、Content-Length、不缓存；大小和内容一致', async () => {
    const t = setup();
    const file = tunnelFile(1024 * 1024 + 123);
    let opened = '';
    t.serve(async (url) => {
      opened = url;
      return file.response;
    });
    const handle = t.downloads.start(
      '/api/issues/i/files/fil_a?apiVersion=1&tunnelVersion=1',
      'a/b\r\n报告.zip',
      file.data.length,
    );
    const response = await firstResponse(t);
    expect(t.navigations).toEqual([`/__download/${'ab'.repeat(16)}`]);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="a_b__.zip"; filename*=UTF-8''${encodeURIComponent('a_b报告.zip')}`,
    );
    expect(response.headers.get('content-length')).toBe(String(file.data.length));
    expect(response.headers.get('cache-control')).toBe('no-store');
    const saved = new Uint8Array(await response.arrayBuffer());
    expect(saved).toEqual(file.data);
    expect(await settled(handle)).toMatchObject({ status: 'done', received: file.data.length });
    expect(opened).toContain('/files/fil_a?');
  }, 30_000);

  it('下载那边不读：页面从隧道读的不超过 credit 窗口（256 KiB）加一块', async () => {
    const t = setup();
    const file = tunnelFile(8 * 1024 * 1024);
    t.serve(async () => file.response);
    const handle = t.downloads.start('/f', 'f.bin', file.data.length);
    await firstResponse(t);
    await vi.waitFor(() => expect(handle.state.received).toBe(DOWNLOAD_WINDOW));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(handle.state.received).toBe(DOWNLOAD_WINDOW);
    expect(file.read()).toBeLessThanOrEqual(DOWNLOAD_WINDOW + 32 * 1024);
    handle.cancel();
  });

  it('浏览器取消下载：页面收到 cancel，停止读隧道', async () => {
    const t = setup();
    const file = tunnelFile(8 * 1024 * 1024);
    t.serve(async () => file.response);
    const handle = t.downloads.start('/f', 'f.bin', undefined);
    const response = await firstResponse(t);
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(await settled(handle)).toMatchObject({ status: 'cancelled' });
    await vi.waitFor(() => expect(file.cancelled()).toBe(true));
  });

  it('页面上取消、或页面离开（abortAll）：浏览器的下载失败，隧道的流取消', async () => {
    for (const how of ['cancel', 'abortAll'] as const) {
      const t = setup();
      const file = tunnelFile(8 * 1024 * 1024);
      t.serve(async () => file.response);
      const handle = t.downloads.start('/f', 'f.bin', file.data.length);
      const response = await firstResponse(t);
      const reader = response.body!.getReader();
      await reader.read();
      if (how === 'cancel') handle.cancel();
      else t.downloads.abortAll();
      await expect(
        (async () => {
          for (;;) if ((await reader.read()).done) return 'ended';
        })(),
      ).rejects.toThrow();
      expect(handle.state.status).toBe('cancelled');
      await vi.waitFor(() => expect(file.cancelled()).toBe(true));
    }
  });

  it('隧道读到一半失败：下载失败，写明原因', async () => {
    const t = setup();
    t.serve(async () => {
      let sent = false;
      return new Response(
        new ReadableStream<Uint8Array>({
          pull: (controller) => {
            if (sent) return controller.error(new Error('outcome_unknown'));
            sent = true;
            controller.enqueue(new Uint8Array(1000));
          },
        }),
      );
    });
    const handle = t.downloads.start('/f', 'f.bin', 5000);
    const response = await firstResponse(t);
    await expect(response.arrayBuffer()).rejects.toThrow();
    expect(await settled(handle)).toMatchObject({ status: 'failed', problem: 'failed' });
  });

  it('大小不确定（原址文件，交上后可能改过）：worker 不写 Content-Length；进度的总数用隧道回答的 content-length（D2）', async () => {
    const t = setup();
    const file = tunnelFile(300 * 1024);
    t.serve(
      async () =>
        new Response(file.response.body, { status: 200, headers: { 'content-length': String(file.data.length) } }),
    );
    const handle = t.downloads.start('/f', 'f.bin', undefined);
    const response = await firstResponse(t);
    expect(response.headers.get('content-length')).toBeNull();
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(file.data);
    expect(await settled(handle)).toMatchObject({
      status: 'done',
      received: file.data.length,
      total: file.data.length,
    });
  });

  it('读到一半连接给出了原因：下载中断说那个原因，不露类名；读正文的错误被浏览器换掉时也取回它（D5）', async () => {
    const t = setup();
    const cut = new ApiError(0, 'network_error', '没有收到主机完整的回答', '主机处理时出错（internal_error）');
    t.serve(async () => {
      let sent = false;
      const response = new Response(
        new ReadableStream<Uint8Array>({
          pull: (controller) => {
            // As Chromium hands the reader a TypeError of its own instead of the stream's error.
            if (sent) return controller.error(new TypeError('network error'));
            sent = true;
            controller.enqueue(new Uint8Array(1000));
          },
        }),
      );
      markBodyFailure(response, () => cut);
      return response;
    });
    const handle = t.downloads.start('/f', 'f.bin', 5000);
    const response = await firstResponse(t);
    await expect(response.arrayBuffer()).rejects.toThrow();
    expect(await settled(handle)).toMatchObject({
      status: 'failed',
      problem: 'failed',
      detail: '主机处理时出错（internal_error）',
    });
  });

  it('连接不让发（例如中转繁忙）：下载中断说连接给的原因，不是 ApiError: 连不上主机（D5）', async () => {
    const t = setup();
    t.serve(async () => {
      throw new ApiError(0, 'network_error', '连不上主机', '中转服务暂时繁忙');
    });
    const handle = t.downloads.start('/f', 'f.bin', 5000);
    const response = await firstResponse(t);
    await expect(response.arrayBuffer()).rejects.toThrow();
    expect(await settled(handle)).toMatchObject({ status: 'failed', problem: 'failed', detail: '中转服务暂时繁忙' });
  });

  it('主机回的不是 200（例如设备离线 503）：下载失败', async () => {
    const t = setup();
    t.serve(async () => new Response('{}', { status: 503 }));
    const handle = t.downloads.start('/f', 'f.bin', 10);
    const response = await firstResponse(t);
    await expect(response.arrayBuffer()).rejects.toThrow();
    expect(await settled(handle)).toMatchObject({ status: 'failed', problem: 'failed', detail: 'HTTP 503' });
  });

  it('没有 service worker 接管页面：不开始，也不退回成整个文件的 blob', async () => {
    const t = setup({ noWorker: true });
    const opened = vi.fn();
    t.serve(async () => (opened(), new Response('x')));
    const handle = t.downloads.start('/f', 'f.bin', 10);
    expect(handle.state).toMatchObject({ status: 'failed', problem: 'no_worker' });
    expect(t.navigations).toEqual([]);
    expect(opened).not.toHaveBeenCalled();
  });

  it('浏览器 30 秒没来领：not_claimed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const t = setup();
      const downloads = new Downloads({
        worker: () => ({
          postMessage: (m: unknown, transfer: Transferable[]) =>
            t.broker.register(m, { id: PAGE }, transfer[0] as MessagePort),
        }),
        navigate: () => {},
        open: async () => new Response('x'),
        generation: () => 1,
      });
      const handle = downloads.start('/f', 'f.bin', 1);
      await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(handle.state).toMatchObject({ status: 'failed', problem: 'not_claimed' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('service worker 只认登记过的', () => {
  it('不认识的 id、领过一次的 id：204（导航到此为止，页面留在原地），不走静态站', async () => {
    const t = setup();
    expect((await t.broker.respond('/__download/00000000000000000000000000000000')).status).toBe(204);
    t.serve(async () => new Response(new Uint8Array(3)));
    t.downloads.start('/f', 'f.bin', 3);
    const response = await firstResponse(t);
    await response.arrayBuffer();
    expect((await t.broker.respond(`/__download/${'ab'.repeat(16)}`)).status).toBe(204);
  });

  it('登记它的页面已经不在、或配对的 generation 变了：204，页面那边是 refused', async () => {
    for (const options of [{ ownerGone: true }, { workerGeneration: 2 }]) {
      const t = setup(options);
      const handle = t.downloads.start('/f', 'f.bin', 3);
      const response = await firstResponse(t);
      expect(response.status).toBe(204);
      expect(await settled(handle)).toMatchObject({ status: 'failed', problem: 'refused' });
    }
  });

  it('流的中途页面没了（WebKit 关掉最后一个页面时不报失败）：每秒检查一次，下载失败', async () => {
    const t = setup();
    // The page sends a little, then nothing more comes from it: it is gone.
    let sent = false;
    t.serve(
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull: (controller) =>
              sent ? new Promise(() => {}) : ((sent = true), controller.enqueue(new Uint8Array(10))),
          }),
        ),
    );
    t.downloads.start('/f', 'f.bin', undefined);
    const response = await firstResponse(t);
    const reader = response.body!.getReader();
    await reader.read();
    t.owners.delete(PAGE);
    await expect(
      (async () => {
        for (;;) if ((await reader.read()).done) return;
      })(),
    ).rejects.toThrow('page gone');
  });

  it('登记的内容不合规矩：不理', () => {
    const base = { type: DOWNLOAD_MESSAGE, id: 'ab'.repeat(16), filename: 'x', size: 1, generation: 1 };
    expect(isRegistration(base)).toBe(true);
    for (const bad of [
      { id: 'short' },
      { id: 'AB'.repeat(16) },
      { size: -1 },
      { size: 1.5 },
      { generation: 'x' },
      { type: 'other' },
      { filename: 'x'.repeat(2000) },
    ])
      expect(isRegistration({ ...base, ...bad }), JSON.stringify(bad)).toBe(false);
    expect(safeFilename('../../etc/passwd')).toBe('.._.._etc_passwd');
    expect(safeFilename('\r\n')).toBe('download');
  });
});
