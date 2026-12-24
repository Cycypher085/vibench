import { expect, it } from '@vibench/test-kit';
import { ISSUE_SUMMARY_MAX, issueRef, issueSummary } from '../src/issue-ref.ts';
import { fc } from './support/property.ts';

const characters = (text: string) => [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment);

it('短的描述原样，长的取前 200，正好切在 emoji 中间时整个不要', () => {
  expect(issueSummary('  原文\n')).toBe('  原文\n');
  expect(issueSummary('字'.repeat(200))).toBe('字'.repeat(200));
  expect(issueSummary('字'.repeat(201))).toBe('字'.repeat(200));
  const head = '字'.repeat(195);
  for (const emoji of ['👨‍👩‍👧', '👍🏽👍🏽', '🇨🇳🇨🇳'])
    expect(issueSummary(head + emoji + '尾')).toBe(head + (emoji.startsWith('👨') ? '' : characters(emoji)[0]));
});

it('引用只带要显示的和比较新旧用的', () => {
  const issue = {
    id: 'iss_1',
    number: 7,
    title: '题',
    description: '写的',
    state: 'done',
    updatedAt: 'T',
    planned: true,
  };
  expect(issueRef(issue)).toEqual({
    id: 'iss_1',
    number: 7,
    title: '题',
    summary: '写的',
    state: 'done',
    updatedAt: 'T',
  });
});

it('对任何描述：是它的开头、不超过上限、由完整的字符组成，再多一个字符就超了', () => {
  const unit = fc.constantFrom('字', 'a', '\n', '😀', '👨‍👩‍👧', '👍🏽', '🇨🇳', 'é', '\r\n');
  const text = fc.array(unit, { minLength: 0, maxLength: 260 }).map((units) => units.join(''));
  fc.assert(
    fc.property(text, (description) => {
      const summary = issueSummary(description);
      expect(description.startsWith(summary)).toBe(true);
      expect(summary.length).toBeLessThanOrEqual(ISSUE_SUMMARY_MAX);
      const all = characters(description);
      const kept = characters(summary);
      expect(kept).toEqual(all.slice(0, kept.length));
      const next = all[kept.length];
      if (next !== undefined) expect(summary.length + next.length).toBeGreaterThan(ISSUE_SUMMARY_MAX);
    }),
  );
});
