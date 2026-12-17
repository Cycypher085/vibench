import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GoQuestion, Inline, Rich } from '../src/features/coordinator/parts.tsx';
import { idle, worker } from '../src/storybook/coordinator/build.ts';

// The Router's reply and a Worker's are markdown as the agent wrote it, tables included; the Worker
// names and short IDs written in them stay references.

const workers = [worker('export-core', idle('2026-12-03T08:00:00.000Z'))];
const drawn = (text: string) => renderToStaticMarkup(createElement(Rich, { text, workers }));
const words = (html: string) => html.replace(/<[^>]*>/g, '');

describe('Rich：回复按 markdown 画', () => {
  const table = [
    '四个任务已建好：',
    '',
    '| 任务 | 内容 | 依赖 |',
    '|---|---|---|',
    '| T1 | 交给 export-core | 无 |',
    '| T2 | CLI `tinyhost pull` | T1 |',
  ].join('\n');

  it('表格画成表格，格子里的短 ID 和 Worker 名字照样是引用', () => {
    const html = drawn(table);
    expect(html).toContain('<table>');
    expect(html).toMatch(/<th>任务<\/th>/);
    expect(html).not.toContain('|---');
    expect(html).toMatch(/<td><span class="ref">T1<\/span><\/td>/);
    expect(html).toMatch(/<button type="button" class="wref"[^>]*>.*export-core<\/button>/);
    expect(html).toContain('<code>tinyhost pull</code>');
  });

  it('有人接着时，Q 的短 ID 能点过去', () => {
    const html = renderToStaticMarkup(
      createElement(GoQuestion.Provider, { value: () => {} }, createElement(Rich, { text: '见 Q2 和 T2', workers })),
    );
    expect(html).toMatch(/<button type="button" class="ref">Q2<\/button>/);
    expect(html).toMatch(/<span class="ref">T2<\/span>/);
  });

  it('行内代码恰好是 Worker 名字时也是引用，已归档的一样；多一个字都不算', () => {
    const name = /<button type="button" class="wref"[^>]*>.*export-core<\/button>/;
    expect(drawn('`export-core` 在做')).toMatch(name);
    expect(drawn('`export-core` 在做')).not.toContain('<code>');
    const gone = [worker('export-core', null, { status: 'archived' })];
    expect(renderToStaticMarkup(createElement(Rich, { text: '**`export-core`**', workers: gone }))).toMatch(name);
    for (const code of ['export-core.ts', 'git log export-core', 'export', 'T1'])
      expect(drawn(`\`${code}\``)).toContain(`<code>${code}</code>`);
  });

  it('Inline 的一行里也一样', () => {
    const html = renderToStaticMarkup(createElement(Inline, { text: '`export-core` 跑 `pnpm test`', workers }));
    expect(html).toMatch(/<button type="button" class="wref"[^>]*>.*export-core<\/button>/);
    expect(html).toContain('<code>pnpm test</code>');
  });

  it('代码块里的名字、短 ID 原样', () => {
    const html = drawn('```\nT1 export-core\n```\n\n```\nexport-core\n```');
    expect(html).not.toContain('wref');
    expect(html).not.toContain('class="ref"');
    expect(words(html)).toContain('T1 export-core');
  });

  it('标题、有序列表、加粗；段内的换行留着', () => {
    const html = drawn('## 结果\n\n1. **一**\n2. 二\n\n第一行\n第二行');
    expect(html).toContain('<h2>结果</h2>');
    expect(html).toContain('<ol>');
    expect(html).toContain('<strong>一</strong>');
    expect(html).toContain('第一行\n第二行');
  });

  it('不替回复里的图片发请求，只写它的说明', () => {
    const html = drawn('![构建图](https://example.com/a.png)');
    expect(html).not.toContain('<img');
    expect(words(html)).toContain('构建图');
  });

  it('正文里的字一个不少（固定种子的随机拼接）', () => {
    const pieces = ['export-core', 'T1', 'Q22', ' ', '中文', '，', 'docs/export-core.md', 'T12x', '(', ')'];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let round = 0; round < 200; round += 1) {
      const text = `前${Array.from({ length: 8 }, () => pieces[next() % pieces.length]).join('')}后`;
      expect(words(drawn(text)), `seed 7 round ${round}`).toBe(text);
    }
  });
});
