import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { issueLabels } from './support/issue-labels.ts';

it('同一份旧库的 Issue 标签、Workbench 分组和项目与 Issue 顺序不变', () => {
  const fixtures = join(import.meta.dirname, '../../server/test/fixtures/decoupling');
  const wire = JSON.parse(readFileSync(join(fixtures, 'wire.json'), 'utf8'));
  const golden = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/decoupling/labels.golden.json'), 'utf8'));
  expect(issueLabels(wire)).toEqual(golden);
});
