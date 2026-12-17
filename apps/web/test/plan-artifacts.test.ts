import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import type { IssueItem, IssueItemVersion } from '../src/lib/api/types.ts';
import {
  ARTIFACT_EMBED,
  artifactFiles,
  artifactsKey,
  artifactsOf,
  artifactTarget,
  boundNotice,
  boundVersion,
  embedVersionLine,
  rehypePlanArtifacts,
} from '../src/lib/plan-artifacts.ts';

// The artifacts a plan names (kb/plans/2026-11-14-plan-artifact-links/artifact-links.md): a link or a
// path in inline code that is the path of one of the issue's artifacts, and which version of it the
// plan meant: the one that was the latest when the plan's version came.

const REPO = '/Users/me/Code/demo';
const PLAN = `${REPO}/kb/plans/a.md`;

/** An artifact with a version at each path, oldest first. */
function artifact(name: string, paths: string[], mime = 'text/html'): IssueItem {
  const id = `ii_${name}`;
  return {
    id,
    issueId: 'iss_1',
    type: 'artifact',
    name,
    createdAt: '2026-11-14T08:00:00.000Z',
    updatedAt: '2026-11-14T08:00:00.000Z',
    versions: paths.map((path, index) => fileVersion(id, name, index + 1, path, mime)),
  };
}

function fileVersion(itemId: string, name: string, version: number, path: string | null, mime: string): IssueItemVersion {
  return {
    id: `iiv_${name}_${version}`,
    issueItemId: itemId,
    version,
    filePath: null,
    sessionId: 'ses_1',
    requestId: null,
    file: {
      id: `fil_${name}_${version}`,
      path,
      mime,
      size: 100 * version,
      sha256: `${version}`.repeat(64),
      stored: true,
      deviceId: path === null ? null : 'dsp_macmini',
      modifiedAt: null,
      width: null,
      height: null,
    },
    state: 'closed',
    sessionReadOnly: false,
    annotations: [],
    decision: null,
    decidedAt: null,
    executionSessionId: null,
    createdAt: '2026-11-14T08:00:00.000Z',
    updatedAt: '2026-11-14T08:00:00.000Z',
  };
}

const d = artifact('d.html', [`${REPO}/kb/plans/a-mockups/d.html`]);
const scope = (artifacts: IssueItem[], planFilePath: string | undefined = PLAN) => ({ planFilePath, artifacts });

describe('artifactTarget：链接和行内代码对上哪个产物', () => {
  it('#68 的写法：相对 plan 文件所在目录的链接', () => {
    expect(artifactTarget('a-mockups/d.html', 'link', scope([d]))).toBe(d);
  });

  it('./、../ 和多余的斜杠先规范化', () => {
    expect(artifactTarget('./a-mockups/d.html', 'link', scope([d]))).toBe(d);
    expect(artifactTarget('../plans/a-mockups/d.html', 'link', scope([d]))).toBe(d);
    expect(artifactTarget('a-mockups/./x/../d.html', 'link', scope([d]))).toBe(d);
    expect(artifactTarget('./a-mockups/d.html', 'code', scope([d]))).toBe(d);
  });

  it('链接按 URI 解码：%20 和中文文件名', () => {
    const spaced = artifact('my file.html', [`${REPO}/kb/plans/a-mockups/my file.html`]);
    const named = artifact('设计 稿.html', [`${REPO}/kb/plans/a-mockups/设计 稿.html`]);
    expect(artifactTarget('a-mockups/my%20file.html', 'link', scope([spaced, named]))).toBe(spaced);
    expect(artifactTarget('a-mockups/%E8%AE%BE%E8%AE%A1%20%E7%A8%BF.html', 'link', scope([spaced, named]))).toBe(named);
    expect(artifactTarget('a-mockups/设计%20稿.html', 'link', scope([spaced, named]))).toBe(named);
  });

  it('链接去掉 ? 和 # 之后的部分', () => {
    expect(artifactTarget('a-mockups/d.html?theme=dark#cards', 'link', scope([d]))).toBe(d);
    expect(artifactTarget('a-mockups/d.html#cards', 'link', scope([d]))).toBe(d);
  });

  it('解不出的 % 按字面留着，不报错', () => {
    const odd = artifact('100%.html', [`${REPO}/kb/plans/100%.html`]);
    expect(artifactTarget('100%.html', 'link', scope([odd]))).toBe(odd);
    expect(artifactTarget('a%zz.html', 'link', scope([odd]))).toBe('elsewhere');
  });

  it('绝对路径直接比', () => {
    expect(artifactTarget(`${REPO}/kb/plans/a-mockups/d.html`, 'link', scope([d]))).toBe(d);
    expect(artifactTarget(`${REPO}/kb/plans/a-mockups/d.html`, 'code', scope([d]))).toBe(d);
    expect(artifactTarget(`${REPO}/kb/plans/a-mockups/d.html`, 'code', scope([d], undefined))).toBe(d);
    expect(artifactTarget('/kb/plans/a-mockups/d.html', 'code', scope([d]))).toBeUndefined();
  });

  it('行内代码是字面路径：% 和 # 不解码、不去掉', () => {
    const sharp = artifact('c#.html', [`${REPO}/kb/plans/a-mockups/c#.html`]);
    const percent = artifact('a%20b.html', [`${REPO}/kb/plans/a-mockups/a%20b.html`]);
    const spaced = artifact('a b.html', [`${REPO}/kb/plans/a-mockups/a b.html`]);
    expect(artifactTarget('a-mockups/c#.html', 'code', scope([sharp, percent, spaced]))).toBe(sharp);
    expect(artifactTarget('a-mockups/a%20b.html', 'code', scope([sharp, percent, spaced]))).toBe(percent);
    expect(artifactTarget('a-mockups/a b.html', 'code', scope([sharp, percent, spaced]))).toBe(spaced);
  });

  it('从仓库根目录起的行内代码路径：按末尾一段对上', () => {
    expect(artifactTarget('kb/plans/a-mockups/d.html', 'code', scope([d]))).toBe(d);
    expect(artifactTarget('a-mockups/d.html', 'code', scope([d], undefined))).toBe(d);
    expect(artifactTarget('d.html', 'link', scope([d]))).toBe(d);
  });

  it('两个产物都以它结尾：不处理', () => {
    const other = artifact('other-d.html', [`${REPO}/tmp/a-mockups/d.html`]);
    expect(artifactTarget('a-mockups/d.html', 'code', scope([d, other], `${REPO}/docs/p.md`))).toBeUndefined();
    expect(artifactTarget('a-mockups/d.html', 'link', scope([d, other], `${REPO}/docs/p.md`))).toBe('elsewhere');
    // The plan's own directory decides first.
    expect(artifactTarget('a-mockups/d.html', 'code', scope([d, other]))).toBe(d);
  });

  it('同一个产物三版路径相同：仍算对上一个', () => {
    const path = `${REPO}/kb/plans/a-mockups/d.html`;
    const thrice = artifact('d.html', [path, path, path]);
    expect(artifactTarget('a-mockups/d.html', 'link', scope([thrice]))).toBe(thrice);
    expect(artifactTarget('kb/plans/a-mockups/d.html', 'code', scope([thrice]))).toBe(thrice);
  });

  it('同名产物换过路径：任何一版的路径对上都算', () => {
    const moved = artifact('d.html', [`${REPO}/tmp/d.html`, `${REPO}/kb/plans/a-mockups/d.html`]);
    expect(artifactTarget('tmp/d.html', 'code', scope([moved]))).toBe(moved);
    expect(artifactTarget('a-mockups/d.html', 'link', scope([moved]))).toBe(moved);
  });

  it('网址、mailto、页内锚点：不处理', () => {
    for (const href of ['https://vibench.dev/a-mockups/d.html', 'mailto:me@example.com', '#a-mockups/d.html', '//host/a-mockups/d.html'])
      expect(artifactTarget(href, 'link', scope([d])), href).toBeUndefined();
  });

  it('指向别的文件的相对链接是「别处」，对不上的行内代码不处理', () => {
    expect(artifactTarget('a-mockups/e.html', 'link', scope([d]))).toBe('elsewhere');
    expect(artifactTarget('../../src/models.ts', 'link', scope([d]))).toBe('elsewhere');
    expect(artifactTarget('', 'link', scope([d]))).toBe('elsewhere');
    expect(artifactTarget('a-mockups/', 'link', scope([d]))).toBe('elsewhere');
    expect(artifactTarget('a-mockups/e.html', 'code', scope([d]))).toBeUndefined();
    expect(artifactTarget('pnpm test', 'code', scope([d]))).toBeUndefined();
    expect(artifactTarget('', 'code', scope([d]))).toBeUndefined();
    expect(artifactTarget('ockups/d.html', 'code', scope([d]))).toBeUndefined();
  });

  it('规范化后还以 ../ 开头的不按末尾一段认', () => {
    expect(artifactTarget('../a-mockups/d.html', 'code', scope([d], undefined))).toBeUndefined();
    expect(artifactTarget('../a-mockups/d.html', 'code', scope([d]))).toBeUndefined();
  });

  it('没有路径的文件对不上，artifactsOf 只留产物', () => {
    const pathless: IssueItem = { ...artifact('d.html', []), id: 'ii_pathless' };
    pathless.versions = [fileVersion('ii_pathless', 'd.html', 1, null, 'text/html')];
    const plan: IssueItem = { ...artifact('plan', []), id: 'ii_plan', type: 'plan', name: null };
    expect(artifactTarget('d.html', 'code', scope([pathless]))).toBeUndefined();
    expect(artifactsOf([plan, d])).toEqual([d]);
    expect(artifactsOf(undefined)).toEqual([]);
  });
});

describe('boundVersion：plan 说的那一版', () => {
  const path = `${REPO}/kb/plans/a-mockups/d.html`;
  const three = artifact('d.html', [path, path, path]);
  const [v1, , v3] = three.versions;

  it('记下的版本在，而且是最新的', () => {
    const bound = boundVersion(three, { [three.id]: v3!.id })!;
    expect(bound).toEqual({ version: v3, deleted: false, latest: 3 });
    expect(boundNotice(bound)).toBeUndefined();
  });

  it('记下的版本在，但已有新版', () => {
    const bound = boundVersion(three, { [three.id]: v1!.id })!;
    expect(bound).toEqual({ version: v1, deleted: false, latest: 3 });
    expect(boundNotice(bound)).toEqual({ kind: 'newer', text: 'plan 引用的是第 1 版，已有第 3 版' });
  });

  it('记下的版本已删：最新版，标出已删除', () => {
    const bound = boundVersion(three, { [three.id]: 'iiv_gone' })!;
    expect(bound).toEqual({ version: v3, deleted: true, latest: 3 });
    expect(boundNotice(bound)).toEqual({ kind: 'deleted', text: 'plan 引用的版本已删除，打开的是最新版' });
  });

  it('快照里没有这个产物、整个快照没有：最新版，不提示', () => {
    const records: Array<Record<string, string> | undefined> = [{}, { ii_other: 'iiv_x' }, undefined];
    for (const recorded of records) {
      const bound = boundVersion(three, recorded)!;
      expect(bound).toEqual({ version: v3, deleted: false, latest: 3 });
      expect(boundNotice(bound)).toBeUndefined();
    }
  });

  it('一个版本都没有的产物：没有可打开的', () => {
    expect(boundVersion(artifact('empty.html', []), {})).toBeUndefined();
  });

  it('预览框名字后面那一句：第几版；已有新版；原版本已删除', () => {
    expect(embedVersionLine(boundVersion(three, { [three.id]: v3!.id })!)).toBe('第 3 版');
    expect(embedVersionLine(boundVersion(three, undefined)!)).toBe('第 3 版');
    expect(embedVersionLine(boundVersion(three, { [three.id]: v1!.id })!)).toBe('第 1 版 · 已有第 3 版');
    expect(embedVersionLine(boundVersion(three, { [three.id]: 'iiv_gone' })!)).toBe('第 3 版 · 原版本已删除，显示最新版');
  });
});

describe('artifactFiles：产物的各版，给查看器', () => {
  it('从旧到新，名字取 item 的，带上第几版', () => {
    const moved = artifact('d.html', [`${REPO}/tmp/d.html`, `${REPO}/kb/plans/a-mockups/d.html`]);
    expect(artifactFiles(moved)).toEqual([
      { id: 'fil_d.html_1', name: 'd.html', mime: 'text/html', size: 100, stored: true, deviceId: 'dsp_macmini', path: `${REPO}/tmp/d.html`, artifact: { itemId: 'ii_d.html', version: 1 } },
      { id: 'fil_d.html_2', name: 'd.html', mime: 'text/html', size: 200, stored: true, deviceId: 'dsp_macmini', path: `${REPO}/kb/plans/a-mockups/d.html`, artifact: { itemId: 'ii_d.html', version: 2 } },
    ]);
  });
});

describe('artifactsKey：产物集合的签名', () => {
  const path = `${REPO}/kb/plans/a-mockups/d.html`;
  const one = artifact('d.html', [path]);

  it('同一路径出新版本不变，顺序也不影响', () => {
    const e = artifact('e.html', [`${REPO}/tmp/e.html`]);
    expect(artifactsKey([artifact('d.html', [path, path]), e])).toBe(artifactsKey([one, e]));
    expect(artifactsKey([e, one])).toBe(artifactsKey([one, e]));
  });

  it('新产物、新路径、产物被删、最新一版换了类型：都会变', () => {
    const key = artifactsKey([one]);
    expect(artifactsKey([one, artifact('e.html', [`${REPO}/tmp/e.html`])])).not.toBe(key);
    expect(artifactsKey([artifact('d.html', [path, `${REPO}/tmp/d.html`])])).not.toBe(key);
    expect(artifactsKey([])).not.toBe(key);
    expect(artifactsKey([artifact('d.html', [path], 'application/pdf')])).not.toBe(key);
  });
});

describe('rehypePlanArtifacts：在语法树上给产物引用打标记', () => {
  const render = (text: string, artifacts: IssueItem[] = [d]) =>
    renderToStaticMarkup(
      createElement(ReactMarkdown, {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [[rehypePlanArtifacts, scope(artifacts)]],
        children: text,
      }),
    );

  it('链接和行内代码对上了就带 data-artifact', () => {
    expect(render('设计稿：[点这里](a-mockups/d.html)')).toContain('<a href="a-mockups/d.html" data-artifact="ii_d.html">点这里</a>');
    expect(render('见 `kb/plans/a-mockups/d.html`。')).toContain('<code data-artifact="ii_d.html">kb/plans/a-mockups/d.html</code>');
  });

  it('链接里套行内代码（#68 的写法）：只标链接', () => {
    const html = render('设计稿：[`a-mockups/d.html`](a-mockups/d.html)');
    expect(html).toContain('<a href="a-mockups/d.html" data-artifact="ii_d.html"><code>a-mockups/d.html</code></a>');
    expect(html.match(/data-artifact/g)).toHaveLength(1);
  });

  it('代码块里的路径不标', () => {
    const html = render('```\nkb/plans/a-mockups/d.html\n```\n\n    kb/plans/a-mockups/d.html\n');
    expect(html).not.toContain('data-artifact');
  });

  it('网址链接和对不上的链接里的行内代码不标', () => {
    expect(render('[`kb/plans/a-mockups/d.html`](https://github.com/x/y)')).not.toContain('data-artifact');
    expect(render('[`kb/plans/a-mockups/d.html`](other/e.html)')).not.toContain('data-artifact');
  });

  it('对不上的链接和行内代码不标；表格、列表里的照样认', () => {
    expect(render('[别的](a-mockups/e.html) 和 `src/models.ts`')).not.toContain('data-artifact');
    const html = render('| 稿 |\n|---|\n| `a-mockups/d.html` |\n\n- 看 [稿](./a-mockups/d.html)');
    expect(html.match(/data-artifact="ii_d\.html"/g)).toHaveLength(2);
  });

  it('没有产物时什么都不标', () => {
    expect(render('[稿](a-mockups/d.html) `a-mockups/d.html`', [])).not.toContain('data-artifact');
  });
});

// The second phase (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md): with `embeds`, the
// same plugin puts an <artifact-embed> after the block that first names an image, an SVG or an HTML
// page. Where exactly depends on the block.
describe('rehypePlanArtifacts 的 embeds：在引用所在的块后面插预览框', () => {
  const e = artifact('e.png', [`${REPO}/kb/plans/a-mockups/e.png`], 'image/png');
  const svg = artifact('f.svg', [`${REPO}/kb/plans/a-mockups/f.svg`], 'image/svg+xml');
  const log = artifact('run.log', [`${REPO}/kb/plans/a-mockups/run.log`], 'text/plain');
  const pdf = artifact('g.pdf', [`${REPO}/kb/plans/a-mockups/g.pdf`], 'application/pdf');
  const render = (text: string, artifacts: IssueItem[] = [d, e], embeds = true) =>
    renderToStaticMarkup(
      createElement(ReactMarkdown, {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [[rehypePlanArtifacts, { ...scope(artifacts), embeds }]],
        children: text,
      }),
    );
  const embed = (item: IssueItem) => `<artifact-embed data-artifact="${item.id}"></artifact-embed>`;
  const D = embed(d);
  const count = (html: string) => html.match(/<artifact-embed/g)?.length ?? 0;

  it('元素名是 artifact-embed，带产物的 item id', () => {
    expect(ARTIFACT_EMBED).toBe('artifact-embed');
    expect(D).toBe('<artifact-embed data-artifact="ii_d.html"></artifact-embed>');
  });

  it('不开 embeds（第一期的用法）：只打标记，不插', () => {
    const html = render('设计稿：[稿](a-mockups/d.html)', [d], false);
    expect(html).toContain('data-artifact="ii_d.html"');
    expect(count(html)).toBe(0);
    expect(
      renderToStaticMarkup(
        createElement(ReactMarkdown, { rehypePlugins: [[rehypePlanArtifacts, scope([d])]], children: '[稿](a-mockups/d.html)' }),
      ),
    ).not.toContain('<artifact-embed');
  });

  it('段落里：那个 p 后面，下一段之前', () => {
    const html = render('设计稿：[稿](a-mockups/d.html)。\n\n下一段');
    expect(html).toBe(`<p>设计稿：<a href="a-mockups/d.html" data-artifact="ii_d.html">稿</a>。</p>${D}\n<p>下一段</p>`);
  });

  it('强调、删除线里的引用：仍是那个段落后面', () => {
    const html = render('看 **[稿](a-mockups/d.html)** 和 ~~`a-mockups/e.png`~~\n\n下一段');
    expect(html).toContain(`</del></p>${D}${embed(e)}\n<p>下一段</p>`);
  });

  it('标题里：标题后面', () => {
    const html = render('## 稿 `kb/plans/a-mockups/d.html`\n\n正文');
    expect(html).toBe(`<h2>稿 <code data-artifact="ii_d.html">kb/plans/a-mockups/d.html</code></h2>${D}\n<p>正文</p>`);
  });

  it('松散列表（项里有 p）：那个 p 后面，还在这一项里', () => {
    const html = render('- 第一项 [稿](a-mockups/d.html)\n\n- 第二项');
    expect(html).toContain(`<li>\n<p>第一项 <a href="a-mockups/d.html" data-artifact="ii_d.html">稿</a></p>${D}\n</li>`);
    expect(count(html)).toBe(1);
  });

  it('紧凑列表（#68 的写法）：在这一项里、它的子列表前面', () => {
    const html = render('- 设计稿：[`a-mockups/d.html`](a-mockups/d.html)\n  - 子项一\n  - 子项二\n- 另一项');
    expect(html).toContain(
      `<li>设计稿：<a href="a-mockups/d.html" data-artifact="ii_d.html"><code>a-mockups/d.html</code></a>\n${D}<ul>\n<li>子项一</li>`,
    );
    expect(count(html)).toBe(1);
  });

  it('紧凑列表、没有子列表：这一项的末尾', () => {
    const html = render('- 看 [稿](a-mockups/d.html)\n- 另一项');
    expect(html).toContain(`<li>看 <a href="a-mockups/d.html" data-artifact="ii_d.html">稿</a>${D}</li>\n<li>另一项</li>`);
  });

  it('子列表里的引用：在子列表的那一项里，不在外层那一项里', () => {
    const html = render('- 外层\n  - 子项 [稿](a-mockups/d.html)\n  - 子项二');
    expect(html).toContain(`<li>子项 <a href="a-mockups/d.html" data-artifact="ii_d.html">稿</a>${D}</li>\n<li>子项二</li>`);
    expect(count(html)).toBe(1);
  });

  it('有序列表、任务列表同样', () => {
    expect(render('1. 看 [稿](a-mockups/d.html)\n2. 另一项')).toContain(`稿</a>${D}</li>`);
    expect(render('- [ ] 看 [稿](a-mockups/d.html)\n- [x] 另一项')).toContain(`稿</a>${D}</li>`);
  });

  it('表格里：整张表后面，表里不插', () => {
    const html = render('| 稿 | 说明 |\n|---|---|\n| `a-mockups/d.html` | 卡片 |\n| `a-mockups/e.png` | 截图 |\n\n表后的段落');
    expect(html).toContain(`</tbody></table>${D}${embed(e)}\n<p>表后的段落</p>`);
    expect(html.slice(html.indexOf('<table'), html.indexOf('</table>'))).not.toContain('<artifact-embed');
    expect(count(html)).toBe(2);
  });

  it('引用块里：引用块里那一段后面，还在引用块里', () => {
    const html = render('> 见 [稿](a-mockups/d.html)\n>\n> 第二段');
    expect(html).toBe(
      `<blockquote>\n<p>见 <a href="a-mockups/d.html" data-artifact="ii_d.html">稿</a></p>${D}\n<p>第二段</p>\n</blockquote>`,
    );
  });

  it('一段里引用了几个：依次放几个', () => {
    const html = render('先看 `a-mockups/e.png`，再看 [稿](a-mockups/d.html)。\n\n下一段');
    expect(html).toContain(`。</p>${embed(e)}${D}\n<p>下一段</p>`);
  });

  it('紧凑列表的一项里引用了几个：依次放在子列表前面', () => {
    const html = render('- 看 `a-mockups/e.png` 和 [稿](a-mockups/d.html)\n  - 子项');
    expect(html).toContain(`稿</a>\n${embed(e)}${D}<ul>`);
  });

  it('同一个产物出现多次：只在第一次的位置嵌，后面的只有标记', () => {
    const html = render('第一次 [稿](a-mockups/d.html)。\n\n第二次 `kb/plans/a-mockups/d.html`。\n\n- 第三次 [稿](a-mockups/d.html)');
    expect(html.match(/data-artifact="ii_d\.html"/g)).toHaveLength(4);
    expect(count(html)).toBe(1);
    expect(html).toContain(`稿</a>。</p>${D}\n<p>第二次`);
    // In one paragraph too.
    expect(count(render('[稿](a-mockups/d.html) 也就是 `a-mockups/d.html`'))).toBe(1);
  });

  it('图片、SVG、HTML 嵌入；文本、PDF 不嵌，只有标记', () => {
    const all = [d, e, svg, log, pdf];
    const html = render(
      ['`a-mockups/d.html`', '`a-mockups/e.png`', '`a-mockups/f.svg`', '`a-mockups/run.log`', '`a-mockups/g.pdf`'].join('\n\n'),
      all,
    );
    expect(html.match(/<code data-artifact=/g)).toHaveLength(5);
    expect(html.match(/<artifact-embed data-artifact="[^"]+"/g)).toEqual([
      '<artifact-embed data-artifact="ii_d.html"',
      '<artifact-embed data-artifact="ii_e.png"',
      '<artifact-embed data-artifact="ii_f.svg"',
    ]);
  });

  it('按产物最新一版的类型定（和 artifactsKey 看的是同一处）', () => {
    const id = 'ii_moved';
    const moved: IssueItem = {
      ...artifact('moved', []),
      id,
      versions: [
        fileVersion(id, 'moved', 1, `${REPO}/kb/plans/a-mockups/moved.html`, 'text/html'),
        fileVersion(id, 'moved', 2, `${REPO}/kb/plans/a-mockups/moved.md`, 'text/markdown'),
      ],
    };
    expect(count(render('`a-mockups/moved.html`', [moved]))).toBe(0);
    const back: IssueItem = { ...moved, versions: [...moved.versions].reverse().map((version, index) => ({ ...version, version: index + 1 })) };
    expect(count(render('`a-mockups/moved.md`', [back]))).toBe(1);
  });

  it('代码块里的路径、对不上的链接：没有标记，也不嵌', () => {
    expect(count(render('```\nkb/plans/a-mockups/d.html\n```\n\n[别的](a-mockups/x.html)'))).toBe(0);
  });

  it('正文的文字不变：有没有预览框，文字节点一样', () => {
    const text = '- 设计稿：[`a-mockups/d.html`](a-mockups/d.html)\n  - 子项\n\n| 稿 |\n|---|\n| `a-mockups/e.png` |\n\n> 见 [稿](a-mockups/d.html)';
    const words = (html: string) => html.replace(/<[^>]+>/g, '');
    expect(words(render(text))).toBe(words(render(text, [d, e], false)));
  });
});
