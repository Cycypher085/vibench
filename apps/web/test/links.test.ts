import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import Markdown from '../src/components/Markdown.tsx';
import { isLocalHref } from '../src/lib/links.ts';

// A link in markdown that is a path, not an address (kb/plans/2026-11-14-plan-artifact-links/artifact-links.md):
// the browser would resolve it against the page it is shown on, which is nowhere in Vibench. Every
// markdown on the page shows such a link as words that cannot be pressed.

describe('isLocalHref：不带协议的地址是路径', () => {
  it('相对路径、/ 开头的路径、空串算', () => {
    for (const href of ['a.html', 'a-mockups/d.html', './a.html', '../a.html', '/Users/me/a.html', 'a b.html', 'a.html?x=1#top', ''])
      expect(isLocalHref(href), href).toBe(true);
  });

  it('带协议、// 开头、# 开头的不算', () => {
    for (const href of ['https://vibench.dev/a.html', 'http://x', 'mailto:me@example.com', 'file:///Users/me/a.html', 'vscode://file/a', '//cdn.example.com/a.js', '#验收标准', '#'])
      expect(isLocalHref(href), href).toBe(false);
  });

  it('路径里靠后的冒号不是协议', () => {
    expect(isLocalHref('a/b:c.html')).toBe(true);
    expect(isLocalHref('./a:b')).toBe(true);
  });
});

describe('Markdown 里的链接', () => {
  const html = renderToStaticMarkup(
    createElement(Markdown, {
      text: '[设计稿](a-mockups/d.html)、[根目录的](/repo/a.md)、[本机文件](file:///repo/a.md)、[官网](https://vibench.dev/docs)、[验证](#验收标准)',
    }),
  );

  it('相对路径、/ 开头和被清掉协议的链接：文字还在，没有 href', () => {
    for (const words of ['设计稿', '根目录的', '本机文件']) expect(html).toContain(words);
    expect(html).not.toContain('a-mockups/d.html');
    expect(html).not.toContain('/repo/a.md');
    expect(html.match(/<a /g)).toHaveLength(2);
    expect(html.match(/data-dead-link/g)).toHaveLength(3);
    expect(html).toContain('相对路径的链接，Vibench 打不开');
  });

  it('网址在新标签页打开，页内锚点照旧', () => {
    expect(html).toMatch(/<a [^>]*href="https:\/\/vibench\.dev\/docs"[^>]*target="_blank"/);
    expect(html).toMatch(/<a [^>]*href="#验收标准"|<a [^>]*href="#%E9%AA%8C%E6%94%B6%E6%A0%87%E5%87%86"/);
  });
});
