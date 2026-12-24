import { PAGE_SKELETON } from '@vibench/connection/artifact-page';
import { describe, expect, it, vi } from 'vitest';
import {
  ARTIFACT_DOCUMENT_CSP,
  hostedPlan,
  imageSize,
  PIXEL_LIMIT,
  pageDocument,
  PREVIEW_LIMIT,
  PREVIEW_TYPES,
  PreviewLoader,
  rasterType,
  sandboxDocument,
  svgDocument,
} from '../src/lib/tunnel/preview.ts';

// What the hosted page does with an artifact (tunnel-spec「产物读取与下载」, PRD 功能 10): images,
// HTML and SVG fetched through the tunnel into memory only up to 10 MiB, an image only when its
// header says it has at most 20 megapixels, HTML and SVG only in a sandboxed frame with a strict CSP
// of their own; anything bigger or unknown, and every PDF, is a download. Whatever a preview's blob
// is, opened on its own as a page it runs nothing (security review 4, 7, 11).

const MiB = 1024 * 1024;

function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

function gif(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(13);
  bytes.set(new TextEncoder().encode('GIF89a'));
  new DataView(bytes.buffer).setUint16(6, width, true);
  new DataView(bytes.buffer).setUint16(8, height, true);
  return bytes;
}

/**
 * A GIF whose logical screen is `screen` and whose first image is `frame` at `at`: a global colour
 * table and a graphic control extension before it, as encoders write them. `frames: 0` stops after
 * the extension (no image at all); `cut` drops that many bytes off the end.
 */
function gifWithFrame(
  screen: { width: number; height: number },
  frame: { width: number; height: number },
  { at = { left: 0, top: 0 }, frames = 1, cut = 0 }: { at?: { left: number; top: number }; frames?: number; cut?: number } = {},
): Uint8Array {
  const bytes: number[] = [];
  const u16 = (n: number) => bytes.push(n & 0xff, (n >> 8) & 0xff);
  bytes.push(...new TextEncoder().encode('GIF89a'));
  u16(screen.width);
  u16(screen.height);
  // A global colour table of 2 entries (size field 0), background 0, no aspect ratio.
  bytes.push(0x80, 0, 0, 0, 0, 0, 255, 255, 255);
  // Graphic control extension: 4 bytes of data, then the block terminator.
  bytes.push(0x21, 0xf9, 4, 0, 0, 0, 0, 0);
  for (let index = 0; index < frames; index++) {
    bytes.push(0x2c);
    u16(at.left);
    u16(at.top);
    u16(frame.width);
    u16(frame.height);
    // No local colour table; LZW minimum code size 2, one data sub-block, its terminator.
    bytes.push(0, 2, 2, 0x4c, 0x01, 0);
  }
  bytes.push(0x3b);
  return new Uint8Array(cut ? bytes.slice(0, -cut) : bytes);
}

function jpeg(width: number, height: number): Uint8Array {
  // SOI, an APP0 segment to skip, then SOF0 with the size.
  const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...sof, ...new Array(9).fill(0)]);
}

function webp(kind: 'VP8X' | 'VP8L' | 'VP8 ', width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(40);
  const text = new TextEncoder();
  bytes.set(text.encode('RIFF'), 0);
  bytes.set(text.encode('WEBP'), 8);
  bytes.set(text.encode(kind), 12);
  const view = new DataView(bytes.buffer);
  if (kind === 'VP8X') {
    view.setUint8(24, (width - 1) & 0xff);
    view.setUint16(25, (width - 1) >> 8, true);
    view.setUint8(27, (height - 1) & 0xff);
    view.setUint16(28, (height - 1) >> 8, true);
  } else if (kind === 'VP8L') {
    bytes[20] = 0x2f;
    const bits = (width - 1) | ((height - 1) << 14);
    view.setUint32(21, bits, true);
  } else {
    bytes.set([0x9d, 0x01, 0x2a], 23);
    view.setUint16(26, width, true);
    view.setUint16(28, height, true);
  }
  return bytes;
}

describe('图片的尺寸（解码之前从文件头读）', () => {
  it('PNG、GIF、JPEG、WebP（VP8X、VP8L、VP8）', () => {
    expect(imageSize(png(1200, 800))).toEqual({ width: 1200, height: 800 });
    expect(imageSize(gifWithFrame({ width: 64, height: 32 }, { width: 64, height: 32 }))).toEqual({ width: 64, height: 32 });
    expect(imageSize(jpeg(4032, 3024))).toEqual({ width: 4032, height: 3024 });
    expect(imageSize(webp('VP8X', 5000, 3000))).toEqual({ width: 5000, height: 3000 });
    expect(imageSize(webp('VP8L', 300, 200))).toEqual({ width: 300, height: 200 });
    expect(imageSize(webp('VP8 ', 640, 480))).toEqual({ width: 640, height: 480 });
  });

  it('GIF 按逻辑屏和第一帧的并集算（Chromium 按首帧放大画布，审阅第 7 条）：1×1 的屏、16000² 的首帧是 2.56 亿像素', () => {
    expect(imageSize(gifWithFrame({ width: 1, height: 1 }, { width: 16000, height: 16000 }))).toEqual({
      width: 16000,
      height: 16000,
    });
    // An image placed off the screen's corner reaches as far as its offset plus its size.
    expect(
      imageSize(gifWithFrame({ width: 100, height: 100 }, { width: 50, height: 50 }, { at: { left: 90, top: 10 } })),
    ).toEqual({ width: 140, height: 100 });
    // The usual: the first frame inside the screen, the screen's size.
    expect(imageSize(gifWithFrame({ width: 64, height: 32 }, { width: 64, height: 32 }))).toEqual({ width: 64, height: 32 });
  });

  it('GIF 读不到第一帧（没有图像、在描述符里截断）：undefined，只能下载', () => {
    expect(imageSize(gifWithFrame({ width: 1, height: 1 }, { width: 1, height: 1 }, { frames: 0 }))).toBeUndefined();
    // Cut inside the image descriptor: its size is not all there.
    const whole = gifWithFrame({ width: 1, height: 1 }, { width: 16000, height: 16000 });
    expect(imageSize(whole.subarray(0, 6 + 7 + 6 + 8 + 6))).toBeUndefined();
    // Only the header and the screen: no frame either.
    expect(imageSize(gif(64, 32))).toBeUndefined();
  });

  it('文件头说是哪种位图：PNG、GIF、JPEG、WebP；别的（SVG、HTML、不认识的）undefined', () => {
    expect(rasterType(png(1, 1))).toBe('image/png');
    expect(rasterType(gifWithFrame({ width: 1, height: 1 }, { width: 1, height: 1 }))).toBe('image/gif');
    expect(rasterType(jpeg(1, 1))).toBe('image/jpeg');
    expect(rasterType(webp('VP8L', 1, 1))).toBe('image/webp');
    expect(rasterType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeUndefined();
    expect(rasterType(new TextEncoder().encode('<html><script>1</script>'))).toBeUndefined();
  });

  it('读不出尺寸的（截断的、不认识的格式）：undefined', () => {
    expect(imageSize(png(10, 10).subarray(0, 20))).toBeUndefined();
    expect(imageSize(new TextEncoder().encode('BM....'))).toBeUndefined();
    expect(imageSize(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBeUndefined();
  });
});

describe('托管页面怎么处理一个产物', () => {
  const file = (mime: string, size: number) => ({ mime, size });

  it('10 MiB 以内的图片、HTML、SVG 预览；文本照旧读开头；别的只能下载', () => {
    expect(hostedPlan(file('image/png', 2 * MiB))).toBe('image');
    expect(hostedPlan(file('image/svg+xml', 1000))).toBe('svg');
    expect(hostedPlan(file('text/html', 1000))).toBe('page');
    expect(hostedPlan(file('text/plain', 50 * MiB))).toBe('text');
    expect(hostedPlan(file('application/zip', 1000))).toBe('download');
  });

  it('PDF 多小都只能下载：浏览器的 PDF 查看器在带 sandbox 的框里不显示，不带 sandbox 又与页面同源（审阅第 11 条）', () => {
    expect(hostedPlan(file('application/pdf', 1000))).toBe('download');
    expect(hostedPlan(file('application/pdf', 0))).toBe('download');
  });

  it('超过 10 MiB 的图片、HTML、SVG：只能下载', () => {
    for (const mime of ['image/png', 'image/svg+xml', 'text/html'])
      expect(hostedPlan(file(mime, PREVIEW_LIMIT + 1)), mime).toBe('download');
    expect(hostedPlan(file('image/png', PREVIEW_LIMIT))).toBe('image');
  });
});

describe('HTML、SVG 放进隔离框之前', () => {
  const utf8 = (text: string) => new TextEncoder().encode(text);
  const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${ARTIFACT_DOCUMENT_CSP}">`;

  it('最前面加上更严的 CSP，去掉原来的 CSP 和 refresh；有 doctype 时放在它后面', () => {
    const html = sandboxDocument(
      utf8(
        '<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><meta http-equiv=refresh content="0;url=https://evil"></head><body>x</body></html>',
      ),
    );
    expect(html.startsWith(`<!DOCTYPE html>${CSP_META}`)).toBe(true);
    expect(html).not.toContain('default-src *');
    expect(html).not.toMatch(/refresh/i);
    expect(html).toContain('<body>x</body>');
    expect(sandboxDocument(utf8('<html><body>hi</body></html>')).startsWith(`${CSP_META}<html>`)).toBe(true);
    expect(ARTIFACT_DOCUMENT_CSP).toBe("default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'");
  });

  it('页面片段（设计 skill 的格式）先补外壳，再在 doctype 后面加 CSP；完整的文档不补', () => {
    const fragment = '<title>方案 A</title><style>main{color:red}</style><main>设计稿</main>';
    expect(pageDocument(utf8(fragment))).toBe(PAGE_SKELETON + fragment);
    expect(sandboxDocument(utf8(fragment))).toBe(
      `<!doctype html>${CSP_META}${PAGE_SKELETON.slice('<!doctype html>'.length)}${fragment}`,
    );
    for (const document of ['<!doctype html><title>x</title>', '<!-- 报告 -->\n<html><body>x</body></html>'])
      expect(pageDocument(utf8(document)), document).toBe(document);
    // Its own CSP and refresh are taken out after the skeleton too.
    const sneaky = sandboxDocument(utf8('<meta http-equiv="Content-Security-Policy" content="default-src *"><p>x</p>'));
    expect(sneaky).not.toContain('default-src *');
    expect(sneaky).toContain(`${PAGE_SKELETON.slice('<!doctype html>'.length)}<p>x</p>`);
  });

  it('和本机页面（Server 的 view=page）补出来的逐字相同：BOM 去掉，外壳一字不差', () => {
    const fragment = utf8('<title>x</title><main>设计稿</main>');
    const marked = new Uint8Array([0xef, 0xbb, 0xbf, ...fragment]);
    // What the server sends for a fragment: the skeleton's bytes, then the file's, less its byte order mark.
    const served = new TextDecoder().decode(new Uint8Array([...utf8(PAGE_SKELETON), ...fragment]));
    expect(pageDocument(marked)).toBe(served);
    expect(pageDocument(fragment)).toBe(served);
  });

  it('SVG 包成一个只有 <img> 的页面：data URI，不执行它的脚本、不取外部资源', () => {
    const page = svgDocument(
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    );
    expect(page).toContain(ARTIFACT_DOCUMENT_CSP);
    expect(page).toMatch(/<img [^>]*src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+"/);
    expect(page).not.toContain('<script>');
  });
});

describe('预览的读取', () => {
  function setup(
    responses: Record<string, () => Response | Promise<Response>>,
    rasterize: (svg: Uint8Array) => Promise<Blob> = async () => new Blob([png(64, 32) as BlobPart], { type: 'image/png' }),
  ) {
    const fetched: string[] = [];
    const signals: AbortSignal[] = [];
    const urls: string[] = [];
    const revoked: string[] = [];
    const blobs: Blob[] = [];
    const rasterized: string[] = [];
    let made = 0;
    const loader = new PreviewLoader({
      fetch: (url, init) => {
        fetched.push(url);
        if (init?.signal) signals.push(init.signal);
        return Promise.resolve(responses[url]!());
      },
      createObjectURL: (blob) => {
        blobs.push(blob);
        const url = `blob:${++made}:${blob.type}:${blob.size}`;
        urls.push(url);
        return url;
      },
      revokeObjectURL: (url) => void revoked.push(url),
      rasterize: (svg) => {
        rasterized.push(new TextDecoder().decode(svg));
        return rasterize(svg);
      },
    });
    return { loader, fetched, signals, urls, revoked, blobs, rasterized };
  }
  const ok = (bytes: Uint8Array) => () => new Response(bytes as BodyInit, { status: 200 });

  it('图片：读完、看过尺寸，成 blob URL；最后一个使用方放手时 revoke', async () => {
    const t = setup({ '/a': ok(png(100, 100)) });
    const first = t.loader.acquire('/a', { kind: 'image', mime: 'image/png' });
    const second = t.loader.acquire('/a', { kind: 'image', mime: 'image/png' });
    expect(await first.result).toBe('blob:1:image/png:33');
    expect(await second.result).toBe('blob:1:image/png:33');
    expect(t.fetched).toEqual(['/a']);
    first.release();
    expect(t.revoked).toEqual([]);
    second.release();
    expect(t.revoked).toEqual(['blob:1:image/png:33']);
  });

  it('像素超过 2000 万的小文件（解码炸弹）：不解码，只能下载', async () => {
    const t = setup({ '/bomb': ok(png(50_000, 50_000)) });
    await expect(t.loader.acquire('/bomb', { kind: 'image', mime: 'image/png' }).result).rejects.toMatchObject({
      reason: 'too_many_pixels',
    });
    expect(t.urls).toEqual([]);
    expect(50_000 * 50_000).toBeGreaterThan(PIXEL_LIMIT);
  });

  it('看不出尺寸的图片：只能下载', async () => {
    const t = setup({ '/odd': ok(new TextEncoder().encode('not an image')) });
    await expect(t.loader.acquire('/odd', { kind: 'image', mime: 'image/png' }).result).rejects.toMatchObject({
      reason: 'unknown_size',
    });
  });

  it('不知道大小也硬限 10 MiB：读到超过就中止，不再往下读', async () => {
    let pulled = 0;
    const endless = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull: (controller) => {
            pulled += 1;
            controller.enqueue(new Uint8Array(MiB));
          },
        }),
      );
    const t = setup({ '/big': endless });
    await expect(t.loader.acquire('/big', { kind: 'page', mime: 'text/html' }).result).rejects.toMatchObject({
      reason: 'too_large',
    });
    expect(pulled).toBeLessThanOrEqual(12);
    expect(t.signals[0]!.aborted).toBe(true);
  });

  it('同时最多读 2 个，其余排队', async () => {
    const gates: Array<() => void> = [];
    const held = () => new Promise<Response>((resolve) => gates.push(() => resolve(new Response(png(1, 1) as BodyInit))));
    const t = setup({ '/1': held, '/2': held, '/3': held });
    const all = ['/1', '/2', '/3'].map((url) => t.loader.acquire(url, { kind: 'image', mime: 'image/png' }));
    await Promise.resolve();
    expect(t.fetched).toEqual(['/1', '/2']);
    gates[0]!();
    await all[0]!.result;
    await vi.waitFor(() => expect(t.fetched).toEqual(['/1', '/2', '/3']));
    gates[1]!();
    gates[2]!();
    await Promise.all(all.map((entry) => entry.result));
  });

  it('关掉（放手）时还在读：取消请求，排队的直接不读', async () => {
    const gates: Array<() => void> = [];
    const held = () => new Promise<Response>((resolve) => gates.push(() => resolve(new Response(png(1, 1) as BodyInit))));
    const t = setup({ '/1': held, '/2': held, '/3': held });
    const [a, b, c] = ['/1', '/2', '/3'].map((url) => t.loader.acquire(url, { kind: 'image', mime: 'image/png' }));
    await vi.waitFor(() => expect(t.fetched).toEqual(['/1', '/2']));
    a!.release();
    c!.release();
    expect(t.signals[0]!.aborted).toBe(true);
    await expect(a!.result).rejects.toMatchObject({ reason: 'cancelled' });
    await expect(c!.result).rejects.toMatchObject({ reason: 'cancelled' });
    gates[1]!();
    await b!.result;
    expect(t.fetched).toEqual(['/1', '/2']);
  });

  it('请求失败：failed，带上原来的错误', async () => {
    const t = setup({ '/x': () => Promise.reject(new Error('tunnel down')) });
    await expect(t.loader.acquire('/x', { kind: 'page', mime: 'text/html' }).result).rejects.toMatchObject({
      reason: 'failed',
    });
    const u = setup({ '/y': () => new Response('{}', { status: 500 }) });
    await expect(u.loader.acquire('/y', { kind: 'page', mime: 'text/html' }).result).rejects.toMatchObject({
      reason: 'failed',
    });
  });

  it('GIF 的首帧比逻辑屏大（审阅第 7 条：35 字节的 1×1 屏、16000² 的首帧）：不解码，只能下载', async () => {
    const t = setup({ '/g': ok(gifWithFrame({ width: 1, height: 1 }, { width: 16000, height: 16000 })) });
    await expect(t.loader.acquire('/g', { kind: 'image', mime: 'image/gif' }).result).rejects.toMatchObject({
      reason: 'too_many_pixels',
    });
    expect(t.urls).toEqual([]);
  });

  it('位图的 blob 类型按文件头定，不用交上时说的 mime（说是 PNG、其实是 GIF：image/gif）', async () => {
    const t = setup({ '/a': ok(gifWithFrame({ width: 8, height: 8 }, { width: 8, height: 8 })) });
    expect(await t.loader.acquire('/a', { kind: 'image', mime: 'image/png' }).result).toMatch(/^blob:\d+:image\/gif:/);
  });

  it('SVG 缩略图（审阅第 4 条）：画成 PNG 再给 <img>，SVG 原文从不进 blob；单独打开也只是一张图', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><script>alert(1)</script></svg>';
    const t = setup({ '/s': ok(new TextEncoder().encode(svg)) });
    expect(await t.loader.acquire('/s', { kind: 'image', mime: 'image/svg+xml' }).result).toMatch(
      /^blob:\d+:image\/png:/,
    );
    expect(t.rasterized).toEqual([svg]);
    for (const blob of t.blobs) expect(await blob.text()).not.toContain('<script>');
    // The same with the type said another way.
    const u = setup({ '/s': ok(new TextEncoder().encode(svg)) });
    expect(await u.loader.acquire('/s', { kind: 'image', mime: 'IMAGE/SVG+XML; charset=utf-8' }).result).toMatch(
      /^blob:\d+:image\/png:/,
    );
  });

  it('SVG 画不出来（解码失败、画布被污染）：failed，格子回到图标；画出来的不是 PNG 也不用', async () => {
    const t = setup({ '/s': ok(new TextEncoder().encode('<svg/>')) }, () => Promise.reject(new Error('decode')));
    await expect(t.loader.acquire('/s', { kind: 'image', mime: 'image/svg+xml' }).result).rejects.toMatchObject({
      reason: 'failed',
    });
    const u = setup({ '/s': ok(new TextEncoder().encode('<svg/>')) }, async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }));
    await expect(u.loader.acquire('/s', { kind: 'image', mime: 'image/svg+xml' }).result).rejects.toMatchObject({
      reason: 'failed',
    });
    expect(u.urls).toEqual([]);
  });

  it('不是位图也不是 SVG、却按图片读（说是 image/png、其实是 HTML）：只能下载，不成 blob', async () => {
    const t = setup({ '/h': ok(new TextEncoder().encode('<html><script>alert(1)</script></html>')) });
    await expect(t.loader.acquire('/h', { kind: 'image', mime: 'image/png' }).result).rejects.toMatchObject({
      reason: 'unknown_size',
    });
    expect(t.urls).toEqual([]);
  });

  it('每种预览的 blob 类型都在单独打开也不运行任何东西的那几种里', async () => {
    const t = setup({
      '/png': ok(png(10, 10)),
      '/gif': ok(gifWithFrame({ width: 4, height: 4 }, { width: 4, height: 4 })),
      '/jpg': ok(jpeg(10, 10)),
      '/webp': ok(webp('VP8L', 10, 10)),
      '/svg': ok(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
      '/html': ok(new TextEncoder().encode('<script>1</script>')),
    });
    await Promise.all([
      t.loader.acquire('/png', { kind: 'image', mime: 'image/png' }).result,
      t.loader.acquire('/gif', { kind: 'image', mime: 'image/gif' }).result,
      t.loader.acquire('/jpg', { kind: 'image', mime: 'image/jpeg' }).result,
      t.loader.acquire('/webp', { kind: 'image', mime: 'image/webp' }).result,
      t.loader.acquire('/svg', { kind: 'image', mime: 'image/svg+xml' }).result,
      t.loader.acquire('/svg', { kind: 'svg_page', mime: 'image/svg+xml' }).result,
      t.loader.acquire('/html', { kind: 'page', mime: 'text/html' }).result,
    ]);
    expect(t.blobs).toHaveLength(7);
    for (const blob of t.blobs) expect(PREVIEW_TYPES, blob.type).toContain(blob.type);
    expect([...PREVIEW_TYPES].toSorted()).toEqual(
      ['image/gif', 'image/jpeg', 'image/png', 'image/webp', 'text/html;charset=utf-8'].toSorted(),
    );
  });

  it('HTML 和 SVG 读成加了 CSP 的页面，声明 UTF-8（不然框里按 windows-1252 显示中文）', async () => {
    const t = setup({
      '/p': ok(new TextEncoder().encode('<h1>x</h1>')),
      '/s': ok(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    });
    expect(await t.loader.acquire('/p', { kind: 'page', mime: 'text/html' }).result).toMatch(/^blob:\d+:text\/html;charset=utf-8:/);
    expect(await t.loader.acquire('/s', { kind: 'svg_page', mime: 'image/svg+xml' }).result).toMatch(
      /^blob:\d+:text\/html;charset=utf-8:/,
    );
    // `<h1>x</h1>` is a page fragment: its frame gets it after the skeleton.
    expect(await t.blobs[0]!.text()).toBe(sandboxDocument(new TextEncoder().encode('<h1>x</h1>')));
    expect(await t.blobs[0]!.text()).toContain(`${PAGE_SKELETON.slice('<!doctype html>'.length)}<h1>x</h1>`);
  });

  describe('给沙箱站点的页面（C 期）：读成文本，不成 blob', () => {
    it('页面片段补外壳、完整的文档原样，和 pageDocument 逐字相同；没有 blob，放手时也没有要 revoke 的', async () => {
      const fragment = new TextEncoder().encode('﻿<title>方案</title><p>中文</p>');
      const whole = new TextEncoder().encode('<!doctype html><html><p>x</p>');
      const t = setup({ '/f': ok(fragment), '/w': ok(whole) });
      const first = t.loader.acquireDocument('/f');
      const second = t.loader.acquireDocument('/f');
      expect(await first.result).toBe(PAGE_SKELETON + '<title>方案</title><p>中文</p>');
      expect(await first.result).toBe(pageDocument(fragment));
      expect(await second.result).toBe(await first.result);
      expect(await t.loader.acquireDocument('/w').result).toBe('<!doctype html><html><p>x</p>');
      expect(t.fetched).toEqual(['/f', '/w']);
      first.release();
      second.release();
      expect(t.urls).toEqual([]);
      expect(t.revoked).toEqual([]);
    });

    it('没有 CSP 的 meta：CSP 由沙箱站点的响应头给（blob: 框继承它）；页面自己带的 meta 也不动', async () => {
      const page = '<meta http-equiv="Content-Security-Policy" content="default-src *"><p>x</p>';
      const t = setup({ '/p': ok(new TextEncoder().encode(page)) });
      const text = await t.loader.acquireDocument('/p').result;
      expect(text).not.toContain(ARTIFACT_DOCUMENT_CSP);
      expect(text).toBe(PAGE_SKELETON + page);
    });

    it('同样硬限 10 MiB：读到超过就中止，只能下载', async () => {
      const endless = () =>
        new Response(new ReadableStream<Uint8Array>({ pull: (controller) => controller.enqueue(new Uint8Array(MiB)) }));
      const t = setup({ '/big': endless });
      await expect(t.loader.acquireDocument('/big').result).rejects.toMatchObject({ reason: 'too_large' });
      expect(t.signals[0]!.aborted).toBe(true);
    });

    it('和图片、页面的预览共用同时最多 2 个的额度；放手时还在排队就不读', async () => {
      const gates: Array<() => void> = [];
      const held = () => new Promise<Response>((resolve) => gates.push(() => resolve(new Response(png(1, 1) as BodyInit))));
      const t = setup({ '/1': held, '/2': held, '/doc': ok(new TextEncoder().encode('<p>x</p>')), '/later': ok(new TextEncoder().encode('<p>y</p>')) });
      const images = ['/1', '/2'].map((url) => t.loader.acquire(url, { kind: 'image', mime: 'image/png' }));
      const doc = t.loader.acquireDocument('/doc');
      const later = t.loader.acquireDocument('/later');
      await Promise.resolve();
      expect(t.fetched).toEqual(['/1', '/2']);
      later.release();
      await expect(later.result).rejects.toMatchObject({ reason: 'cancelled' });
      gates[0]!();
      expect(await doc.result).toBe(`${PAGE_SKELETON}<p>x</p>`);
      gates[1]!();
      await Promise.all(images.map((entry) => entry.result));
      expect(t.fetched).toEqual(['/1', '/2', '/doc']);
    });

    it('同一个地址的文本和 blob 预览各读各的：不会把文本当成 blob URL 去 revoke', async () => {
      const t = setup({ '/p': ok(new TextEncoder().encode('<p>x</p>')) });
      const page = t.loader.acquire('/p', { kind: 'page', mime: 'text/html' });
      const doc = t.loader.acquireDocument('/p');
      expect(await page.result).toMatch(/^blob:/);
      expect(await doc.result).toBe(`${PAGE_SKELETON}<p>x</p>`);
      doc.release();
      page.release();
      expect(t.revoked).toEqual([await page.result]);
    });

    it('请求失败：failed', async () => {
      const t = setup({ '/x': () => Promise.reject(new Error('tunnel down')) });
      await expect(t.loader.acquireDocument('/x').result).rejects.toMatchObject({ reason: 'failed' });
    });

    it('带文件的页面：页面用到的文件经同一条隧道读进来写进页面，页面和文件合起来也不超过 10 MiB', async () => {
      const t = setup({
        '/p': ok(new TextEncoder().encode('<!doctype html><img src="a.png">')),
        '/q': ok(new TextEncoder().encode('<!doctype html><img src="a.png">')),
        '/a': ok(new Uint8Array([1, 2, 3])),
        '/big': ok(new Uint8Array(10 * MiB)),
      });
      const inline = (url: string) => async (html: string, read: (url: string) => Promise<Uint8Array>) =>
        html.replace('a.png', String(await read(url)));
      expect(await t.loader.acquireDocument('/p', inline('/a')).result).toBe('<!doctype html><img src="1,2,3">');
      // Kept apart from the same page read without its files.
      expect(await t.loader.acquireDocument('/p').result).toBe('<!doctype html><img src="a.png">');
      await expect(t.loader.acquireDocument('/q', inline('/big')).result).rejects.toMatchObject({ reason: 'too_large' });
      expect(t.fetched).toEqual(['/p', '/a', '/p', '/q', '/big']);
    });
  });
});
