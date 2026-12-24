import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { attachmentName } from '@vibench/connection/attachments';
import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { Prose } from '../src/components/Prose.tsx';
import { DescriptionProse } from '../src/features/attachments/IssueAttachments.tsx';
import type { IssueAttachment } from '../src/lib/api/types.ts';

// An Issue's description with the `![[name]]` of its attachments drawn where they are written
// (kb/plans/2026-12-22-issue-embed-attachments.md), as the Deck's drawer and the Issue dialog draw it.

const MARKS = /[\uE000\uE001]|%EE%80%8[01]/i;

const attachment = (name: string, index: number): IssueAttachment => ({
  id: `ii_${index}`,
  fileId: `fil_${index}`,
  name,
  mime: 'image/png',
  size: 2051,
  width: 800,
  height: 1520,
  createdAt: '2026-12-22T00:00:00.000Z',
});

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const unescape = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity]!);

/** The page's html, the names of the attachments drawn in it, in order, and its words with 〔图〕 for each. */
function drawn(text: string, names: string[]) {
  const html = renderToStaticMarkup(
    createElement(DescriptionProse, {
      issueId: 'iss_1',
      text,
      attachments: names.map(attachment),
      onOpen: () => {},
    }),
  );
  const embedded: string[] = [];
  const rest = html.replace(/<span data-attachment="([^"]*)".*?<\/button><\/span>/gs, (_, name: string) => {
    embedded.push(unescape(name));
    return '〔图〕';
  });
  return { html, embedded, words: unescape(rest.replace(/<[^>]*>/g, '')) };
}

const prose = (text: string) => renderToStaticMarkup(createElement(Prose, { text }));

describe('画在写到的位置', () => {
  it('各占一段的四张图，次序和写的一样', () => {
    const names = ['before-run.png', 'halfway.png', 'section-list.png', 'streaming.png'];
    const text =
      '## 现象\n\n读到一半：\n\n![[halfway.png]]\n\n导航下拉：\n\n![[section-list.png]]\n\n' +
      '- 没开始前\n- 流式输出时\n\n![[before-run.png]]\n\n![[streaming.png]]';
    const { embedded, words } = drawn(text, names);
    expect(embedded).toEqual(['halfway.png', 'section-list.png', 'before-run.png', 'streaming.png']);
    expect(words).not.toContain('![[');
  });

  it('句子中间的不把段落切开，列表项、加粗、表格里的留在原处', () => {
    expect(drawn('调整 ![[a.png]] 中的间距', ['a.png']).html).toMatch(
      /<p>调整 <span data-attachment="a\.png".*<\/span> 中的间距<\/p>/s,
    );
    expect(drawn('- 一\n- 二 ![[a.png]]\n- 三', ['a.png']).html).toMatch(/<li>二 <span data-attachment/);
    expect(drawn('**重点 ![[a.png]]**', ['a.png']).html).toMatch(/<strong>重点 <span data-attachment/);
    expect(drawn('| 图 |\n| - |\n| ![[a.png]] |', ['a.png']).html).toMatch(/<td><span data-attachment/);
  });

  it('同一个附件写两次就画两次', () => {
    expect(drawn('![[a.png]] 和 ![[a.png]]', ['a.png']).embedded).toEqual(['a.png', 'a.png']);
  });

  it('原样显示的 HTML 里也画', () => {
    const { embedded, words } = drawn('<details>\n![[a.png]]\n</details>', ['a.png']);
    expect(embedded).toEqual(['a.png']);
    expect(words).toBe('<details>\n〔图〕\n</details>');
  });

  it.each(['__init__.py', 'a*b*.png', 'www.example.com.png', 'a@b.com.png', 'a`b`.png', 'a~~b~~.png', 'a&amp;b.png'])(
    '名字里有 Markdown 的格式字符：%s',
    (name) => {
      const { embedded, words } = drawn(`看 ![[${name}]] 这里`, [name]);
      expect(embedded).toEqual([name]);
      expect(words).toBe('看 〔图〕 这里');
    },
  );
});

describe('照原文显示', () => {
  it('对不上附件名的', () => {
    const { embedded, words } = drawn('![[a.png]] ![[没有.png]] ![[A.png]]', ['a.png']);
    expect(embedded).toEqual(['a.png']);
    expect(words).toBe('〔图〕 ![[没有.png]] ![[A.png]]');
  });

  it('行内代码和代码块里的', () => {
    const { html, embedded } = drawn('写成 `![[a*b*.png]]`\n\n```md\n![[a*b*.png]]\n```', ['a*b*.png']);
    expect(embedded).toEqual([]);
    expect(html).toContain('<code>![[a*b*.png]]</code>');
    expect(html).toContain('<code class="language-md">![[a*b*.png]]\n</code>');
  });

  it('被 Markdown 当成图片说明、链接地址或代码语言的，换回名字', () => {
    const image = drawn('![[a.png]](https://x.y/b.png)', ['a.png']);
    expect(image.embedded).toEqual([]);
    expect(image.words).toBe('[a.png]');
    const link = drawn('https://x.y/![[图 1.png]]', ['图 1.png']);
    expect(link.words).toBe('https://x.y/![[图 1.png]]');
    expect(link.html).not.toMatch(MARKS);
    expect(drawn('[看](https://x.y/![[a.png]])', ['a.png']).html).toBe(prose('[看](https://x.y/![[a.png]])'));
    expect(drawn('```![[a.png]]\n1\n```', ['a.png']).html).toBe(prose('```![[a.png]]\n1\n```'));
  });

  it('描述里本来就有记号用的字符：一个都不画，文字不变', () => {
    const text = '![[a.png]] ![[\uE0000\uE001]]';
    const { html, embedded } = drawn(text, ['a.png']);
    expect(embedded).toEqual([]);
    expect(html).toBe(prose(text));
  });
});

// ---- any description, any names ----

const NAMES = fc.uniqueArray(
  fc
    .oneof(
      fc.string({ unit: 'binary', minLength: 1, maxLength: 12 }),
      fc.stringMatching(/^[-*_~`<>&;.@:#!()\\ a-c0-9]{1,12}$/),
      fc.constantFrom('__init__.py', 'www.example.com.png', 'https:--x.y', '&lt;', '截图 1.png'),
    )
    .map(attachmentName)
    .filter((name) => !MARKS.test(name)),
  { minLength: 1, maxLength: 5 },
);

const IN_WORDS = [
  (at: string) => at,
  (at: string) => `调整 ${at} 中的间距`,
  (at: string) => `- 一\n- 二 ${at}\n  1. ${at}`,
  (at: string) => `> 引用 ${at}`,
  (at: string) => `**重点 ${at} 后面** 和 *强调 ${at}*`,
  (at: string) => `## 标题 ${at}`,
  (at: string) => `| 图 | 说明 |\n| - | - |\n| ${at} | 一 |`,
  (at: string) => `[看 ${at}](https://x.y)`,
];
const IN_CODE = [
  (at: string) => `写成 \`${at}\` 这样`,
  (at: string) => `\`\`\`md\n${at}\n\`\`\``,
  (at: string) => `~~~\n前 ${at} 后\n~~~`,
  (at: string) => `    ${at}`,
];

const DESCRIPTION = NAMES.chain((names) =>
  fc.record({
    names: fc.constant(names),
    pieces: fc.array(
      fc.record({
        name: fc.constantFrom(...names),
        code: fc.boolean(),
        form: fc.nat(IN_WORDS.length * IN_CODE.length - 1),
      }),
      { minLength: 1, maxLength: 6 },
    ),
  }),
);
type Written = typeof DESCRIPTION extends fc.Arbitrary<infer T> ? T : never;

const form = ({ code, form: n }: Written['pieces'][number]) => (code ? IN_CODE : IN_WORDS)[n % (code ? 4 : 8)]!;
const written = ({ pieces }: Written) => pieces.map((piece) => form(piece)(`![[${piece.name}]]`)).join('\n\n段落\n\n');

it('property（固定种子）：文字里的依次画出，代码里的原文都在，不留记号', () => {
  fc.assert(
    fc.property(DESCRIPTION, (description) => {
      const { html, embedded, words } = drawn(written(description), description.names);
      const expected = description.pieces
        .filter((piece) => !piece.code)
        .flatMap((piece) => Array<string>(form(piece)('@').split('@').length - 1).fill(piece.name));
      expect(embedded).toEqual(expected);
      const inCode = description.pieces.filter((piece) => piece.code).map((piece) => `![[${piece.name}]]`);
      let from = 0;
      for (const source of inCode) {
        from = words.indexOf(source, from);
        expect(from).toBeGreaterThanOrEqual(0);
        from += source.length;
      }
      expect(words.split('![[')).toHaveLength(inCode.length + 1);
      expect(html).not.toMatch(MARKS);
    }),
  );
});

it('property（固定种子）：没有附件的描述和 Prose 画的逐字相同', () => {
  fc.assert(
    fc.property(DESCRIPTION, (description) => {
      const text = written(description);
      expect(drawn(text, []).html).toBe(prose(text));
      expect(drawn(text, ['别的附件.png']).html).toBe(prose(text));
    }),
  );
});
