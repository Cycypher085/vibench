import { describe, expect, it } from 'vitest';
import type { SessionSummary } from '../src/lib/api/types.ts';
import { splitFrontmatter, summaryFolds, summaryState } from '../src/lib/session-summary.ts';

// The summary a session wrote, in the session pane's header (M2 PRD「会话总结」): which of its five
// states it is in, what each button asks the server for (POST /api/sessions/:id/summary/refresh), and
// how the text is folded: the YAML frontmatter the kb skill starts its files with is kept apart, so
// the fold begins with what the summary says.

function summary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    status: 'found',
    path: 'kb/sessions/2026-10-24-login.md',
    text: '# 登录接口\n\n做完了。',
    firstSentence: '登录接口',
    truncated: false,
    readAt: '2026-10-24T10:05:00.000Z',
    error: null,
    ...overrides,
  };
}

describe('总结的状态', () => {
  it('从没找过是 none，四种已知的照 Server 的 status，不认识的是 unknown', () => {
    expect(summaryState(null)).toBe('none');
    expect(summaryState(summary({ status: 'locating', path: null, text: null }))).toBe('locating');
    expect(summaryState(summary())).toBe('found');
    expect(summaryState(summary({ status: 'not_found', path: null, text: null }))).toBe('not_found');
    expect(summaryState(summary({ status: 'failed', error: 'device offline' }))).toBe('failed');
    expect(summaryState(summary({ status: 'archived' }))).toBe('unknown');
  });
});

describe('开头的 frontmatter', () => {
  const KB = '---\ncreated: 2026-10-24\ntags:\n  - sessions\n---\n\n# 登录接口\n\n做完了。\n';

  it('kb skill 写的总结：frontmatter 和正文分开，拼起来与原文一字不差', () => {
    const { frontmatter, body } = splitFrontmatter(KB);
    expect(frontmatter).toBe('---\ncreated: 2026-10-24\ntags:\n  - sessions\n---\n');
    expect(body).toBe('\n# 登录接口\n\n做完了。\n');
    expect(frontmatter! + body).toBe(KB);
  });

  it('前面可以有空行；以 ... 结束也算；Windows 换行；开头的 BOM 不挡住它', () => {
    expect(splitFrontmatter('\n\n---\na: 1\n...\n正文').frontmatter).toBe('\n\n---\na: 1\n...\n');
    expect(splitFrontmatter('---\r\na: 1\r\n---\r\n正文')).toEqual({
      frontmatter: '---\r\na: 1\r\n---\r\n',
      body: '正文',
    });
    expect(splitFrontmatter('﻿---\na: 1\n---\n正文').body).toBe('正文');
  });

  it('没有 frontmatter：整篇是正文；第一行有文字时中间的 --- 只是分隔线', () => {
    expect(splitFrontmatter('# 登录接口\n\n---\n\n做完了。')).toEqual({
      frontmatter: null,
      body: '# 登录接口\n\n---\n\n做完了。',
    });
    expect(splitFrontmatter('')).toEqual({ frontmatter: null, body: '' });
  });

  it('frontmatter 没有结束行：整篇都算 frontmatter，和 Server 取第一句的规则一样', () => {
    expect(splitFrontmatter('---\na: 1\n# 标题')).toEqual({ frontmatter: '---\na: 1\n# 标题', body: '' });
  });
});

describe('默认折叠', () => {
  it('短的总结整篇显示，不折叠', () => {
    expect(summaryFolds(null, '# 登录接口\n\n做完了。')).toBe(false);
  });

  it('有 frontmatter（展开才看得到）、行多或字多时折叠到前几行', () => {
    expect(summaryFolds('---\na: 1\n---\n', '做完了。')).toBe(true);
    expect(summaryFolds(null, Array.from({ length: 8 }, (_, index) => `- 第 ${index + 1} 项`).join('\n'))).toBe(true);
    expect(summaryFolds(null, '做完了。'.repeat(120))).toBe(true);
  });

  it('只有 frontmatter、没有正文：不折叠，frontmatter 直接显示', () => {
    expect(summaryFolds('---\na: 1\n---\n', '\n')).toBe(false);
  });
});
