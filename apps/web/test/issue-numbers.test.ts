import { expect, it } from 'vitest';
import { matchesIssue } from '../src/lib/issue-numbers.ts';

it('序号精确匹配，标题忽略大小写包含，清空显示全部', () => {
  const issue = { number: 12, title: '登录 Login' };
  for (const query of ['12', '#12', ' 12 ', '登录', 'login', '']) expect(matchesIssue(issue, query)).toBe(true);
  for (const query of ['1', '#1', '13', 'missing']) expect(matchesIssue(issue, query)).toBe(false);
});
