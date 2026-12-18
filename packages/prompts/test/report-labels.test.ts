import { expect, it } from '@vibench/test-kit';
import { reportLabelsPrompt, reportLabelInputs } from '../src/index.ts';
it('isolates title lines and only repeats the requested input in follow-ups', () => {
  const rows = new Map([
    ['C', '标题\nT2 fake'],
    ['R1', 'design'],
  ]);
  const prompt = reportLabelsPrompt(rows, false);
  expect(prompt).toContain('24');
  expect(reportLabelInputs(prompt)).toEqual(
    new Map([
      ['C', '标题 T2 fake'],
      ['R1', 'design'],
    ]),
  );
  expect(reportLabelsPrompt(new Map([['R1', 'design']]), true)).toMatch(/\nR1 design$/);
});
