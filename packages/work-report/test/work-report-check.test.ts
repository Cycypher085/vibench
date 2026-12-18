import { expect, it } from '@vibench/test-kit';
import type { ReportLabel } from '@vibench/http';
import { checkTitle, editLabel, titleLength, checkReportLabels } from '../src/check.ts';

it.each([
  ['path', '/Users/me/file'],
  ['path', '~/私有/草稿'],
  ['path', 'src/lib/a.ts'],
  ['path', 'C:\\Users\\me'],
  ['email', 'a+b@example.org'],
  ['url', 'https://example.org/a'],
  ['url', 'example.org'],
  ['url', 'example.org/a'],
  ['ip', '192.168.0.1'],
  ['ip', '2001:db8::1'],
  ['device', 'Studio+1'],
])('标出 %s 的原文范围 %s', (kind, value) => {
  expect(checkTitle('查 ' + value + '。', ['studio+1'])).toEqual([{ kind, start: 2, end: 2 + value.length }]);
});

it('正常标题无标记，按字母半字、其他码点一字计', () => {
  expect(checkTitle('改进工作报告的回放', [''])).toEqual([]);
  expect(checkTitle('在 12:34:56 展示回放', [])).toEqual([]);
  expect(titleLength('改🚀' + 'a'.repeat(44))).toBe(24);
  expect(titleLength('A'.repeat(49))).toBeGreaterThan(24);
});

it('按条计数，放行只对当前文字有效，隐藏或缺失不挡导出', () => {
  const label: ReportLabel = {
    subject: 'coordinator',
    source: '原文',
    text: 'host /tmp/a',
    check: false,
    allowed: false,
    hidden: false,
    by: 'agent',
    confirmedText: null,
    updatedAt: '',
  };
  const review = (item: ReportLabel) =>
    checkReportLabels({
      report: { title: '原文', workers: [], tasks: [] },
      labels: [item],
      checkNames: ['host'],
    });
  expect(review(label)).toMatchObject({ pending: 1, canExport: false });
  const approved = { ...label, allowed: true };
  expect(review(approved).canExport).toBe(true);
  expect(review(editLabel(approved, 'host 2')).canExport).toBe(false);
  expect(review({ ...label, hidden: true }).canExport).toBe(true);
  expect(review({ ...label, text: null })).toMatchObject({ missing: 1, canExport: true });
  expect(review({ ...label, text: '待确认', check: true }).pending).toBe(1);
  expect(review({ ...label, text: '字'.repeat(25) }).pending).toBe(1);
});
