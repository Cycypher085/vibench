import { describe, expect, it } from '@vibench/test-kit';
import { firstSentence } from '../src/domain/first-sentence.ts';

// The first sentence of a session's summary (coordination record, 决定「总结的第一句」): the
// session card shows it, and the agent's command line (/agent/v1's summaryFirstSentence) gives the
// same, so the server works it out in one place. kb skill summaries start with YAML frontmatter,
// which taken naively makes the first sentence "---".

describe('总结的第一句', () => {
  it('跳过开头的 frontmatter 和空行，取标题，去掉 # 标记', () => {
    const text =
      '---\ncreated: 2026-10-24\ntags: [session, m2]\n---\n\n# 会话命名 M2 · H：HTTP 契约与迁移\n\n做完了。\n';
    expect(firstSentence(text)).toBe('会话命名 M2 · H：HTTP 契约与迁移');
  });

  it('普通段落：截到第一个句号、问号或叹号，标点留着', () => {
    expect(firstSentence('登录接口做完了。测试全部通过。')).toBe('登录接口做完了。');
    expect(firstSentence('为什么第二次登录会失败？查了日志。')).toBe('为什么第二次登录会失败？');
    expect(firstSentence('全部完成！下一步是验证。')).toBe('全部完成！');
    expect(firstSentence('Added the login endpoint. Tests pass.')).toBe('Added the login endpoint.');
    expect(firstSentence('Is it done? Yes.')).toBe('Is it done?');
    expect(firstSentence('Done! Next.')).toBe('Done!');
  });

  it('英文句点后面紧跟着字符时不算句末（文件名、版本号、小数）', () => {
    expect(firstSentence('Fixed views.ts for v1.2 and 3.5 KB files. Then more.')).toBe(
      'Fixed views.ts for v1.2 and 3.5 KB files.',
    );
    expect(firstSentence('改了 views.ts')).toBe('改了 views.ts');
  });

  it('没有句号的一行取到行尾，不接下一行', () => {
    expect(firstSentence('第一行没有句号\n第二行。')).toBe('第一行没有句号');
    expect(firstSentence('first line\r\nsecond line.')).toBe('first line');
  });

  it('标题的各级 # 和结尾的 # 都去掉；# 后面没有空格的不是标题', () => {
    expect(firstSentence('### 三级标题')).toBe('三级标题');
    expect(firstSentence('## 标题 ##')).toBe('标题');
    expect(firstSentence('#3 号问题修好了。')).toBe('#3 号问题修好了。');
    expect(firstSentence('C# 的部分没动。')).toBe('C# 的部分没动。');
  });

  it('只有 # 的空标题不算文字，取后面一行', () => {
    expect(firstSentence('#\n\n正文。')).toBe('正文。');
  });

  it('首行的列表和引用标记也去掉，有序列表的序号不当作句号', () => {
    expect(firstSentence('1. 加了登录接口。\n2. 补了测试。')).toBe('加了登录接口。');
    expect(firstSentence('- 加了登录接口')).toBe('加了登录接口');
    expect(firstSentence('> 引用的一句话。')).toBe('引用的一句话。');
  });

  it('开头的缩进、空行、BOM 和 Windows 换行都不影响', () => {
    expect(firstSentence('\uFEFF\r\n\r\n   ## 标题  \r\n正文')).toBe('标题');
    expect(firstSentence('\uFEFF---\r\ntitle: x\r\n---\r\n# 标题')).toBe('标题');
    expect(firstSentence('\n\n---\ntitle: x\n---\n第一句。')).toBe('第一句。');
  });

  it('frontmatter 也可以用 ... 结束', () => {
    expect(firstSentence('---\ntitle: x\n...\n# 标题')).toBe('标题');
  });

  it('超过 120 个字符时截断，末尾是省略号，总共 120 个字符', () => {
    const long = '很'.repeat(200);
    expect(firstSentence(long)).toBe(`${'很'.repeat(119)}…`);
    expect(Array.from(firstSentence(`${'a'.repeat(118)}  ${'b'.repeat(10)}`)!)).toHaveLength(119);
    const emoji = '🙂'.repeat(130);
    expect(Array.from(firstSentence(emoji)!)).toHaveLength(120);
    expect(firstSentence(emoji)).toBe(`${'🙂'.repeat(119)}…`);
  });

  it('正好 120 个字符时原样给出；句号在 120 个字符之内就截到句号', () => {
    const exact = '好'.repeat(120);
    expect(firstSentence(exact)).toBe(exact);
    expect(firstSentence(`${'好'.repeat(100)}。${'后'.repeat(100)}`)).toBe(`${'好'.repeat(100)}。`);
  });

  it('没有可显示的文字时是 null', () => {
    expect(firstSentence(null)).toBeNull();
    expect(firstSentence('')).toBeNull();
    expect(firstSentence('  \n\n\t\n')).toBeNull();
    expect(firstSentence('---\ncreated: 2026-10-24\n---\n\n')).toBeNull();
    expect(firstSentence('#\n##\n')).toBeNull();
  });

  it('frontmatter 没有结束行时整篇都算 frontmatter', () => {
    expect(firstSentence('---\ntitle: x\n# 标题')).toBeNull();
  });
});
