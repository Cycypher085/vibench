import { describe, expect, it } from 'vitest';
import { type BundleFile, bundleFile, bundlePath, inlinePage } from '../src/lib/artifact-bundle.ts';

// An Artifact's files (artifact-bundles.md): paths relative to the main file's directory, as the
// server stored them. The viewer finds what a page or a Markdown file points at among them, and
// makes an HTML page whole (data: URLs, CSS and scripts inline) for a frame that can fetch nothing.

const file = (path: string, mime: string): BundleFile => ({
  path,
  fileId: `cfl_${path}`,
  name: path.split('/').at(-1)!,
  mime,
  size: 10,
});

const tree = {
  main: file('index.html', 'text/html'),
  files: [
    file('shot.png', 'image/png'),
    file('img/a b.png', 'image/png'),
    file('style.css', 'text/css'),
    file('css/fonts.css', 'text/css'),
    file('css/font.woff2', 'font/woff2'),
    file('app.js', 'text/javascript'),
    file('docs/spec-a.md', 'text/markdown'),
  ],
};

describe('bundlePath：引用在同组里的路径', () => {
  it.each([
    ['index.html', 'shot.png', 'shot.png'],
    ['index.html', './shot.png?x=1#top', 'shot.png'],
    ['index.html', 'img/a%20b.png', 'img/a b.png'],
    ['docs/spec-a.md', '../shot.png', 'shot.png'],
    ['docs/spec-a.md', '../index.html', 'index.html'],
    ['css/fonts.css', 'font.woff2', 'css/font.woff2'],
  ])('%s 里的 %s → %s', (from, ref, path) => {
    expect(bundlePath(from, ref)).toBe(path);
  });

  it.each([
    'https://example.com/shot.png',
    'data:image/png;base64,AAAA',
    '/shot.png',
    '//cdn.example.com/a.js',
    '../outside.png',
    'C:\\shot.png',
    '#top',
    '',
  ])('不在同组里：%s', (ref) => {
    expect(bundlePath('index.html', ref)).toBeUndefined();
  });

  it('随机写出的路径：结果永远在主文件目录之内（固定种子）', () => {
    let seed = 20261222;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const parts = ['a', 'b', '.', '..', '', '%2e%2e', 'c.png'];
    for (let round = 0; round < 2000; round++) {
      const from = Array.from({ length: next(3) + 1 }, () => ['x', 'y', 'z.md'][next(3)]).join('/');
      const ref = Array.from({ length: next(5) + 1 }, () => parts[next(parts.length)]).join('/');
      const path = bundlePath(from, ref);
      if (path === undefined) continue;
      expect(path.split('/')).not.toContain('..');
      expect(path.split('/')).not.toContain('.');
      expect(path.startsWith('/')).toBe(false);
      expect(path).not.toBe('');
    }
  });
});

describe('bundleFile：按引用找同组的文件，含主文件', () => {
  it('找得到带的文件和主文件，找不到的是 undefined', () => {
    expect(bundleFile(tree, 'docs/spec-a.md', '../shot.png')?.fileId).toBe('cfl_shot.png');
    expect(bundleFile(tree, 'docs/spec-a.md', '../index.html')).toBe(tree.main);
    expect(bundleFile(tree, 'index.html', 'missing.png')).toBeUndefined();
  });
});

describe('inlinePage：页面要用的文件写进页面里', () => {
  const bytes: Record<string, string> = {
    'shot.png': 'PNG1',
    'img/a b.png': 'PNG2',
    'style.css': 'body{background:url("img/a%20b.png")}\n@import "css/fonts.css";',
    'css/fonts.css': '@font-face{src:url(font.woff2)}',
    'css/font.woff2': 'FONT',
    'app.js': 'window.ok = "</script>";',
  };
  const loaded: string[] = [];
  const load = async (each: BundleFile) => {
    loaded.push(each.path);
    return new TextEncoder().encode(bytes[each.path]!);
  };
  const data = (mime: string, text: string) => `data:${mime};base64,${btoa(text)}`;

  it('图片、样式、脚本、字体都换成页面自带的；别的原样', async () => {
    loaded.length = 0;
    const html = [
      '<!doctype html><html><head>',
      '<link rel="stylesheet" href="style.css">',
      '<script src="app.js" defer></script>',
      '</head><body>',
      '<img src="shot.png" alt="一"><img src=\'./shot.png\'>',
      '<img srcset="shot.png 1x, img/a%20b.png 2x">',
      '<div style="background: url(shot.png)"></div>',
      '<style>.x{background:url("shot.png")}</style>',
      '<img src="https://example.com/x.png"><img src="missing.png">',
      '<a href="docs/spec-a.md">spec</a>',
      '<script>const s = "<img src=shot.png>";</script>',
      '<!-- <img src="shot.png"> -->',
      '</body></html>',
    ].join('');
    const out = await inlinePage(html, 'index.html', tree, load);
    const png = data('image/png', 'PNG1');
    expect(out).toContain(`<img src="${png}" alt="一">`);
    expect(out).toContain(`<img src='${png}'>`);
    expect(out).toContain(`srcset="${png} 1x, ${data('image/png', 'PNG2')} 2x"`);
    expect(out).toContain(`<div style="background: url(&quot;${png}&quot;)">`);
    expect(out).toContain(`<style>.x{background:url("${png}")}</style>`);
    // A stylesheet is written in, its own url() relative to it, an @import of another file of the group in place.
    expect(out).toContain(
      `<style>body{background:url("${data('image/png', 'PNG2')}")}\n@font-face{src:url("${data('font/woff2', 'FONT')}")}</style>`,
    );
    // A script is written in, closed only where it ends.
    expect(out).toContain('<script defer>window.ok = "<\\/script>";</script>');
    // What is not in the group, a link to another document, a script's own text and a comment stay as written.
    expect(out).toContain('<img src="https://example.com/x.png"><img src="missing.png">');
    expect(out).toContain('<a href="docs/spec-a.md">spec</a>');
    expect(out).toContain('<script>const s = "<img src=shot.png>";</script>');
    expect(out).toContain('<!-- <img src="shot.png"> -->');
    // Each file read once.
    expect(loaded.sort()).toEqual([
      'app.js',
      'css/font.woff2',
      'css/fonts.css',
      'img/a b.png',
      'shot.png',
      'style.css',
    ]);
  });

  it('同组里的文档从它自己的目录算起', async () => {
    const out = await inlinePage('<img src="../shot.png">', 'docs/spec-a.html', tree, load);
    expect(out).toBe(`<img src="${data('image/png', 'PNG1')}">`);
  });

  it('没有要换的就原样返回，什么都不读', async () => {
    loaded.length = 0;
    const html = '<p>没有引用 <img src="https://example.com/a.png"></p>';
    expect(await inlinePage(html, 'index.html', tree, load)).toBe(html);
    expect(loaded).toEqual([]);
  });
});
