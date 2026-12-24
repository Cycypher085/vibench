import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import Markdown from '../src/components/Markdown.tsx';
import { Prose } from '../src/components/Prose.tsx';
import { Rich } from '../src/features/coordinator/parts.tsx';
import { PlanMarkdown } from '../src/features/plan-review/PlanMarkdown.tsx';

// Everything the pages draw as markdown goes through components/Markdown.tsx: directly (the file viewer, and
// LazyMarkdown in Signal Box), in the details (Prose), in the Coordinator's replies (Rich) and in a plan.

const ENTRIES: Record<string, FunctionComponent<{ text: string }>> = {
  Markdown: Markdown as unknown as FunctionComponent<{ text: string }>,
  Prose,
  Rich: ({ text }) => createElement(Rich, { text, workers: [] }),
  PlanMarkdown,
};
const drawn = (entry: string, text: string) => renderToStaticMarkup(createElement(ENTRIES[entry]!, { text }));
const words = (html: string) => html.replace(/<[^>]*>/g, '').trim();

describe.each(Object.keys(ENTRIES))('%s：波浪号', (entry) => {
  it('单个的原样显示，路径不变样', () => {
    const path = '/Users/me/Library/Mobile Documents/com~apple~CloudDocs/notes';
    const html = drawn(entry, `在 ${path} 里，约 ~3 到 5~ 天`);
    expect(html).not.toContain('<del>');
    expect(words(html)).toBe(`在 ${path} 里，约 ~3 到 5~ 天`);
  });

  it('一对两个的仍是删除线', () => {
    expect(drawn(entry, '用 ~~旧办法~~ 新办法')).toContain('用 <del>旧办法</del> 新办法');
  });
});

it('property（固定种子）：不连着写的波浪号，不管在哪里都原样显示', () => {
  const word = fc.stringMatching(/^[a-z0-9中文，/]{1,6}$/);
  const text = fc
    .array(fc.tuple(word, fc.constantFrom('~', ' ~', '~ ', ' ~ ', ' ')), { minLength: 1, maxLength: 12 })
    .map((parts) => '起' + parts.map(([letters, mark]) => mark + letters).join('') + '~');
  fc.assert(
    fc.property(text, (source) => {
      const html = drawn('Markdown', source);
      expect(html).not.toContain('<del>');
      expect(words(html)).toBe(source);
    }),
    { seed: 32, numRuns: 300 },
  );
});
