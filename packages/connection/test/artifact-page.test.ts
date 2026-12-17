import { describe, expect, it } from '@vibench/test-kit';
import {
  EMBED_LIMIT,
  embedDocument,
  isPageFragment,
  PAGE_FONT_SOURCES,
  PAGE_MEASURE_SCRIPT,
  PAGE_SCRIPT_SOURCES,
  PAGE_SKELETON,
  PAGE_SNIFF_BYTES,
  PAGE_STYLE_SOURCES,
  type PageSize,
  readPageSize,
  stripPageMetas,
} from '../src/artifact-page.ts';

// Pages in the design skill's format (kb/plans/2026-11-10-design-session-artifact-pages.md「方案」):
// a fragment is shown after PAGE_SKELETON, a complete document as it is. The Server and the hosted
// page both decide with isPageFragment on the file's first bytes, so they wrap exactly the same files.

const utf8 = (text: string) => new TextEncoder().encode(text);
const fragment = (text: string) => isPageFragment(utf8(text));

describe('PAGE_SKELETON：片段前面加的外壳', () => {
  it('和 Claude Code 2.1.321 发布页面的外壳一致：charset、viewport-fit=cover、设计 skill 的基础样式', () => {
    expect(PAGE_SKELETON).toBe(
      '<!doctype html><html><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
        '<style>:root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}' +
        'html{scroll-padding-top:env(safe-area-inset-top,0px)}' +
        'body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}' +
        'img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style></head><body>',
    );
  });

  it('只是前缀：以 <body> 结束，没有结尾标签；它自己是完整文档的开头', () => {
    expect(PAGE_SKELETON.endsWith('<body>')).toBe(true);
    expect(PAGE_SKELETON).not.toMatch(/<\/(body|html)>/);
    expect(isPageFragment(utf8(PAGE_SKELETON))).toBe(false);
  });
});

describe('isPageFragment：去掉 BOM、空白和注释后，开头不是 <!doctype 也不是 <html 就是片段', () => {
  it('设计 skill 写的片段：以 <title>、<style> 开头，或者只有内容', () => {
    for (const text of [
      '<title>方案 A</title><style>body{}</style><main>…</main>',
      '<style>:root{--ink:#111}</style>',
      '<main>x</main>',
      '<head><title>x</title></head>',
      '<meta charset="utf-8"><title>x</title>',
      'plain text',
      '',
    ])
      expect(fragment(text), text).toBe(true);
  });

  it('完整的文档：<!doctype 或 <html，不分大小写', () => {
    for (const text of [
      '<!doctype html><title>x</title>',
      '<!DOCTYPE html>\n<html lang="zh-CN">',
      '<!DocType HTML PUBLIC "-//W3C//DTD HTML 4.01//EN">',
      '<html><head></head></html>',
      '<HTML lang=en>',
      '<html>',
      '<html',
      '<html\n>',
    ])
      expect(fragment(text), text).toBe(false);
  });

  it('BOM、空白、注释在前面不算', () => {
    expect(isPageFragment(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('<!doctype html>')]))).toBe(false);
    expect(isPageFragment(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('<title>x</title>')]))).toBe(true);
    expect(fragment(' \t\r\n\f<!doctype html>')).toBe(false);
    expect(fragment('<!-- 方案 A -->\n<!-- 第二个 --><html>')).toBe(false);
    expect(fragment('<!-- 方案 A -->\n<title>x</title>')).toBe(true);
    // The parser's short comments: `<!-->` and `<!--->` end where they stand.
    expect(fragment('<!--><!doctype html>')).toBe(false);
    expect(fragment('<!---><title>x</title>')).toBe(true);
    // A comment's text is not the start: `<html` inside one does not count.
    expect(fragment('<!-- <html> --><main>x</main>')).toBe(true);
  });

  it('像 <html 但不是 html 元素的标签是片段', () => {
    expect(fragment('<htmlx>')).toBe(true);
    expect(fragment('<html-preview>')).toBe(true);
    expect(fragment('<!doc>')).toBe(true);
  });

  it(`只看开头 ${PAGE_SNIFF_BYTES} 字节：后面的不看；读到的范围里注释没结束，就按原样显示`, () => {
    expect(PAGE_SNIFF_BYTES).toBe(1024);
    const long = utf8(' '.repeat(PAGE_SNIFF_BYTES) + '<!doctype html>');
    expect(isPageFragment(long)).toBe(true);
    expect(isPageFragment(long.subarray(0, PAGE_SNIFF_BYTES))).toBe(true);
    expect(fragment(`<!--${'x'.repeat(PAGE_SNIFF_BYTES)}--><title>x</title>`)).toBe(false);
    expect(fragment('<!-- 没有结束')).toBe(false);
    // A character cut at the end of what is read is no error.
    const cut = utf8(`<title>${'设'.repeat(PAGE_SNIFF_BYTES)}</title>`);
    expect(isPageFragment(cut)).toBe(true);
    expect(isPageFragment(cut.subarray(0, PAGE_SNIFF_BYTES - 1))).toBe(true);
  });
});

describe('外部资源白名单（页面规范第 3 条）', () => {
  it('脚本五个 CDN，样式只有 Google Fonts，字体文件来自 fonts.gstatic.com', () => {
    expect(PAGE_SCRIPT_SOURCES).toEqual([
      'https://cdnjs.cloudflare.com',
      'https://cdn.jsdelivr.net/npm/',
      'https://unpkg.com',
      'https://cdn.tailwindcss.com',
      'https://code.jquery.com',
    ]);
    expect(PAGE_STYLE_SOURCES).toEqual(['https://fonts.googleapis.com']);
    expect(PAGE_FONT_SOURCES).toEqual(['https://fonts.gstatic.com']);
  });
});

// Embedded previews (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md「数据变动」): the
// Server's ?view=embed and the hosted page make the same document, a fragment after its skeleton,
// the page's own CSP and refresh metas taken out (they would block or replace the script) and the
// measuring script at its end, which reports the page's size to the frame's parent.

describe('EMBED_LIMIT', () => {
  it('10 MiB：Server 的 ?view=embed 和托管的读取同一个上限', () => {
    expect(EMBED_LIMIT).toBe(10 * 1024 * 1024);
  });
});

describe('stripPageMetas：去掉页面自带的 CSP 和 refresh meta', () => {
  it('不分大小写、引号有无，属性在前在后都去掉；Report-Only 也去掉', () => {
    for (const meta of [
      '<meta http-equiv="Content-Security-Policy" content="default-src *">',
      "<META HTTP-EQUIV='content-security-policy' CONTENT=\"script-src 'none'\">",
      '<meta content="script-src \'none\'" http-equiv=Content-Security-Policy>',
      '<meta http-equiv = " Content-Security-Policy" content="x">',
      '<meta http-equiv="Content-Security-Policy-Report-Only" content="x">',
      '<meta http-equiv=refresh content="0;url=https://example.com">',
      '<meta http-equiv="Refresh" content="5"/>',
    ])
      expect(stripPageMetas(`<head>${meta}<title>x</title></head>`), meta).toBe('<head><title>x</title></head>');
  });

  it('别的 meta 和正文原样留着', () => {
    const html =
      '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
      '<meta http-equiv="X-UA-Compatible" content="IE=edge"><meta name="refresh" content="x"></head>' +
      '<body><p>Content-Security-Policy 和 refresh 只是正文</p></body>';
    expect(stripPageMetas(html)).toBe(html);
  });

  it('几处都去掉', () => {
    expect(
      stripPageMetas('<meta http-equiv=refresh content=1><p>x</p><meta http-equiv="Content-Security-Policy" content="y">'),
    ).toBe('<p>x</p>');
  });
});

describe('readPageSize：认出量尺寸的脚本报上来的消息', () => {
  it('四个数都是有限的非负数，返回这四个数；多出的字段不带出来', () => {
    expect(readPageSize({ vibenchPageSize: { w: 1280, h: 312, vw: 1280, vh: 800 } })).toEqual({
      w: 1280,
      h: 312,
      vw: 1280,
      vh: 800,
    });
    expect(readPageSize({ vibenchPageSize: { w: 0, h: 0.5, vw: 0, vh: 0, cause: 'load' } })).toEqual({
      w: 0,
      h: 0.5,
      vw: 0,
      vh: 0,
    });
  });

  it('拒收：不是这条消息、少一个数、非数字、负数、NaN、无穷大', () => {
    const good: PageSize = { w: 1280, h: 312, vw: 1280, vh: 800 };
    const rejected: unknown[] = [
      undefined,
      null,
      'vibenchPageSize',
      1280,
      [good],
      {},
      { vibenchPageSize: null },
      { vibenchPageSize: 'x' },
      { vibenchPageSize: [1280, 312, 1280, 800] },
      { v: 1, type: 'size', ...good },
      good,
    ];
    for (const key of ['w', 'h', 'vw', 'vh'] as const)
      for (const value of [undefined, null, '312', true, -1, -0.5, Number.NaN, Infinity, -Infinity, 10n])
        rejected.push({ vibenchPageSize: { ...good, [key]: value } });
    for (const data of rejected) expect(readPageSize(data), String(JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? `${v}n` : v)))).toBeUndefined();
  });
});

/**
 * PAGE_MEASURE_SCRIPT's code, run against a fake window: the document's sizes as given (changed
 * through `page` later), what it posts to its parent collected. Its observer and window listeners are
 * kept to call by hand: `layout` is the observer's callback, `frame` gives the window a new viewport
 * and fires its resize.
 */
function measure(sizes: {
  scrollWidth: number;
  scrollHeight: number;
  clientHeight: number;
  rectHeight: number;
  body?: { scrollWidth: number; scrollHeight: number } | null;
  innerWidth?: number;
  innerHeight?: number;
}) {
  const posted: Array<{ data: unknown; target: string }> = [];
  const observed: unknown[] = [];
  const listeners = new Map<string, () => void>();
  let observe: () => void = () => {};
  const page = { ...sizes };
  const documentElement = {
    get scrollWidth() { return page.scrollWidth; },
    get scrollHeight() { return page.scrollHeight; },
    get clientHeight() { return page.clientHeight; },
    getBoundingClientRect: () => ({ height: page.rectHeight }),
  };
  const document = { documentElement, get body() { return page.body === undefined ? { ...{ scrollWidth: 0, scrollHeight: 0 } } : page.body; } };
  class ResizeObserver {
    constructor(callback: () => void) { observe = callback; }
    observe(target: unknown) { observed.push(target); }
  }
  const code = PAGE_MEASURE_SCRIPT.slice('<script>'.length, -'</script>'.length);
  // The script reads innerWidth and innerHeight as globals, each time it measures: a scope whose
  // getters follow `page`, the rest of the globals Node's own.
  const scope = {
    document,
    parent: { postMessage: (data: unknown, target: string) => posted.push({ data, target }) },
    ResizeObserver,
    addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
    get innerWidth() { return page.innerWidth ?? 1280; },
    get innerHeight() { return page.innerHeight ?? 800; },
  };
  new Function('scope', `with (scope) {${code}}`)(scope);
  return {
    posted,
    observed,
    page,
    load: () => listeners.get('load')!(),
    layout: () => observe(),
    frame: (width: number, height: number) => {
      Object.assign(page, { innerWidth: width, innerHeight: height, clientHeight: height });
      listeners.get('resize')?.();
    },
  };
}

function heights(posted: Array<{ data: unknown }>) {
  return posted.map((each) => {
    const { h, vh } = (each.data as { vibenchPageSize: PageSize }).vibenchPageSize;
    return `${h}@${vh}`;
  });
}

describe('PAGE_MEASURE_SCRIPT：追加在文档末尾，把页面尺寸报给父窗口', () => {
  it('一段 <script>，里面没有提前结束它的 </script', () => {
    expect(PAGE_MEASURE_SCRIPT.startsWith('<script>')).toBe(true);
    expect(PAGE_MEASURE_SCRIPT.endsWith('</script>')).toBe(true);
    expect(PAGE_MEASURE_SCRIPT.slice(1).indexOf('<script')).toBe(-1);
    expect(PAGE_MEASURE_SCRIPT.indexOf('</script')).toBe(PAGE_MEASURE_SCRIPT.length - '</script>'.length);
  });

  it('load 时报一次 {vibenchPageSize: {w, h, vw, vh}}，发给任意源（内层框是 null 源）；观察 html 和 body', () => {
    const t = measure({ scrollWidth: 1280, scrollHeight: 3000, clientHeight: 800, rectHeight: 3000 });
    expect(t.observed).toHaveLength(2);
    t.load();
    expect(t.posted).toEqual([{ data: { vibenchPageSize: { w: 1280, h: 3000, vw: 1280, vh: 800 } }, target: '*' }]);
    expect(readPageSize(t.posted[0]!.data)).toEqual({ w: 1280, h: 3000, vw: 1280, vh: 800 });
  });

  it('比视口矮的页面：h 是文档的实际高度（html 的 getBoundingClientRect，向上取整），不是视口高', () => {
    // documentElement.scrollHeight is never less than the viewport: 800 for a page of 312.4px.
    const t = measure({ scrollWidth: 1280, scrollHeight: 800, clientHeight: 800, rectHeight: 312.4, body: { scrollWidth: 1280, scrollHeight: 296 } });
    t.load();
    expect(t.posted.map((each) => each.data)).toEqual([{ vibenchPageSize: { w: 1280, h: 313, vw: 1280, vh: 800 } }]);
  });

  it('body 的内容溢出 body 但没超出视口：取 body 的 scrollHeight', () => {
    const t = measure({ scrollWidth: 1280, scrollHeight: 800, clientHeight: 800, rectHeight: 100, body: { scrollWidth: 1280, scrollHeight: 450 } });
    t.load();
    expect(t.posted.map((each) => (each.data as { vibenchPageSize: PageSize }).vibenchPageSize.h)).toEqual([450]);
  });

  it('比视口高、或 body 自己滚动（应用布局）：h 是 scrollHeight', () => {
    const tall = measure({ scrollWidth: 1280, scrollHeight: 3000, clientHeight: 800, rectHeight: 2990 });
    tall.load();
    expect((tall.posted[0]!.data as { vibenchPageSize: PageSize }).vibenchPageSize.h).toBe(3000);
    const scrolling = measure({ scrollWidth: 1280, scrollHeight: 800, clientHeight: 800, rectHeight: 800, body: { scrollWidth: 1280, scrollHeight: 2400 } });
    scrolling.load();
    expect((scrolling.posted[0]!.data as { vibenchPageSize: PageSize }).vibenchPageSize.h).toBe(2400);
  });

  it('w 是 html、body 里更宽的 scrollWidth；没有 body 也能量', () => {
    const wide = measure({ scrollWidth: 1280, scrollHeight: 900, clientHeight: 800, rectHeight: 900, body: { scrollWidth: 1800, scrollHeight: 900 } });
    wide.load();
    expect((wide.posted[0]!.data as { vibenchPageSize: PageSize }).vibenchPageSize).toEqual({ w: 1800, h: 900, vw: 1280, vh: 800 });
    const bodiless = measure({ scrollWidth: 1280, scrollHeight: 800, clientHeight: 800, rectHeight: 0, body: null });
    expect(bodiless.observed).toHaveLength(1);
    bodiless.load();
    expect((bodiless.posted[0]!.data as { vibenchPageSize: PageSize }).vibenchPageSize).toEqual({ w: 1280, h: 0, vw: 1280, vh: 800 });
  });

  it('尺寸不变不重复报；变了再报', () => {
    const t = measure({ scrollWidth: 1280, scrollHeight: 800, clientHeight: 800, rectHeight: 300, body: { scrollWidth: 1280, scrollHeight: 300 } });
    t.load();
    t.layout();
    expect(t.posted).toHaveLength(1);
    t.page.rectHeight = 420;
    t.layout();
    t.page.scrollHeight = 1600;
    t.page.rectHeight = 1600;
    t.layout();
    expect(t.posted.map((each) => (each.data as { vibenchPageSize: PageSize }).vibenchPageSize.h)).toEqual([300, 420, 1600]);
  });

  it('框改了尺寸（窗口 resize）也报一次：带着新视口，页面高度没变也报', () => {
    // Taller than the viewport: html's box does not change with the viewport, the observer stays quiet.
    const t = measure({ scrollWidth: 1280, scrollHeight: 3000, clientHeight: 800, rectHeight: 3000 });
    t.load();
    t.frame(1280, 3000);
    expect(t.posted.map((each) => (each.data as { vibenchPageSize: PageSize }).vibenchPageSize)).toEqual([
      { w: 1280, h: 3000, vw: 1280, vh: 800 },
      { w: 1280, h: 3000, vw: 1280, vh: 3000 },
    ]);
    // Only the width: reported too.
    t.frame(1600, 3000);
    expect(t.posted).toHaveLength(3);
    expect((t.posted[2]!.data as { vibenchPageSize: PageSize }).vibenchPageSize).toEqual({ w: 1280, h: 3000, vw: 1600, vh: 3000 });
  });

  it('resize 时量的是新视口下的页面：高度跟着视口走的，resize 那一条已经是新高度，之后观察者再报同一组不重发', () => {
    // A first screen of 100vh and 2000px below it.
    const t = measure({ scrollWidth: 1280, scrollHeight: 2800, clientHeight: 800, rectHeight: 2800 });
    t.load();
    t.page.scrollHeight = 4800;
    t.page.rectHeight = 4800;
    t.frame(1280, 2800);
    expect(heights(t.posted)).toEqual(['2800@800', '4800@2800']);
    t.layout();
    expect(heights(t.posted)).toEqual(['2800@800', '4800@2800']);
  });

  it('视口没变的 resize 不重发；之后页面自己长高，照常再报（带着当时的视口）', () => {
    const t = measure({ scrollWidth: 1280, scrollHeight: 1500, clientHeight: 800, rectHeight: 1500 });
    t.load();
    t.frame(1280, 1500);
    t.frame(1280, 1500);
    t.page.scrollHeight = 2600;
    t.page.rectHeight = 2600;
    t.layout();
    expect(heights(t.posted)).toEqual(['1500@800', '1500@1500', '2600@1500']);
  });
});

describe('embedDocument：内嵌预览看到的文档', () => {
  const FRAGMENT = '<title>方案 A</title><style>main{padding:24px}</style><main>设计稿</main>';
  const DOCUMENT = '<!doctype html><html><head><title>报告</title></head><body>报告</body></html>';

  it('片段：外壳在前，脚本在最后', () => {
    expect(embedDocument(FRAGMENT)).toBe(PAGE_SKELETON + FRAGMENT + PAGE_MEASURE_SCRIPT);
    expect(embedDocument('')).toBe(PAGE_SKELETON + PAGE_MEASURE_SCRIPT);
  });

  it('完整的文档：不补外壳，脚本追加在 </html> 后面（解析器把它放回 body）', () => {
    expect(embedDocument(DOCUMENT)).toBe(DOCUMENT + PAGE_MEASURE_SCRIPT);
  });

  it('开头的 BOM 去掉，片段和完整文档都是', () => {
    expect(embedDocument(`\uFEFF${FRAGMENT}`)).toBe(PAGE_SKELETON + FRAGMENT + PAGE_MEASURE_SCRIPT);
    expect(embedDocument(`\uFEFF${DOCUMENT}`)).toBe(DOCUMENT + PAGE_MEASURE_SCRIPT);
  });

  it('去掉页面自带的 CSP 和 refresh meta（会挡住或换掉脚本）', () => {
    const csp = '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'">';
    const refresh = '<meta http-equiv="refresh" content="0;url=https://example.com">';
    expect(embedDocument(`<!doctype html><html><head>${csp}${refresh}<title>x</title></head><body>x</body></html>`)).toBe(
      `<!doctype html><html><head><title>x</title></head><body>x</body></html>${PAGE_MEASURE_SCRIPT}`,
    );
    expect(embedDocument(`${csp}<p>x</p>`)).toBe(`${PAGE_SKELETON}<p>x</p>${PAGE_MEASURE_SCRIPT}`);
  });

  it('是不是片段和 isPageFragment 看原始字节的结论一样：只看开头 1024 字节', () => {
    for (const text of [
      FRAGMENT,
      DOCUMENT,
      `<!-- 方案 A -->\n${DOCUMENT}`,
      `${' '.repeat(PAGE_SNIFF_BYTES)}<!doctype html>`,
      `<!--${'x'.repeat(PAGE_SNIFF_BYTES)}--><title>x</title>`,
      `<!--${'设'.repeat(400)}--><!doctype html>`,
      `\uFEFF<!--${'x'.repeat(PAGE_SNIFF_BYTES - 10)}--><!doctype html>`,
    ]) {
      const wrapped = embedDocument(text).startsWith(PAGE_SKELETON) && !text.replace(/^\uFEFF/, '').startsWith(PAGE_SKELETON);
      expect(wrapped, text.slice(0, 40)).toBe(isPageFragment(utf8(text)));
    }
  });

  it('对已经补过外壳的页面再拼一次，结果一样（托管拿到的是补过外壳的文本）', () => {
    expect(embedDocument(PAGE_SKELETON + FRAGMENT)).toBe(embedDocument(FRAGMENT));
  });
});
