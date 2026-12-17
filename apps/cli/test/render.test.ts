import { expect, test } from 'bun:test';
import type { AgentArtifact, AgentPlan, AgentPlanVersion } from '@vibench/http';
import { renderArtifact, renderArtifacts, renderPlan, renderPlanText } from '../src/render.ts';

// Version numbers only go up and a deleted version leaves a gap (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md):
// the head line names the versions there are instead of counting them, so it never says "version 3 of 2".

const at = '2026-11-24T00:00:00.000Z';

function version(number: number, state = 'cancelled'): AgentPlanVersion {
  return {
    version: number,
    sha256: 'a'.repeat(64),
    state,
    sessionIndex: 1,
    annotations: [],
    comment: null,
    decision: null,
    decidedAt: null,
    createdAt: at,
  };
}

const plan = (shown: number, numbers: number[]): AgentPlan => ({
  version: shown,
  content: '# Plan\n',
  downloadPath: null,
  versions: numbers.map((n) => version(n, n === numbers.at(-1) ? 'pending' : 'cancelled')),
});

const artifact = (shown: number, numbers: number[]): AgentArtifact => ({
  name: 'a.html',
  version: shown,
  versions: numbers.map((n) => ({ version: n, submissionTitle: `批次 ${n}`, sessionIndex: 1, createdAt: at })),
  file: { name: 'a.html', mime: 'text/html', size: 3, path: '/repo/a.html' } as AgentArtifact['file'],
});

test('plan 有空号：概况和正文的开头写出现有的版本，最新的那一版标 latest', () => {
  expect(renderPlan(plan(3, [1, 3]))).toStartWith('Plan version 3 (latest; versions: 1, 3)\nState: pending\n');
  expect(renderPlan(plan(1, [1, 3]))).toStartWith('Plan version 1 (versions: 1, 3)\nState: cancelled\n');
  expect(renderPlanText(plan(3, [1, 3]))).toBe('Plan version 3 (versions: 1, 3)\n# Plan\n');
});

test('没有空号时也一样写：只有一版', () => {
  expect(renderPlan(plan(1, [1]))).toStartWith('Plan version 1 (latest; versions: 1)\n');
  expect(renderPlanText(plan(2, [1, 2]))).toBe('Plan version 2 (versions: 1, 2)\n# Plan\n');
});

test('产物有空号：开头写出现有的版本，版本列表照号列出', () => {
  expect(renderArtifact(artifact(4, [1, 4]))).toStartWith('a.html: version 4 (versions: 1, 4)\nSubmission: 批次 4\n');
  expect(renderArtifact(artifact(4, [1, 4]))).toContain('\nVersions:\nv1 · ');
  expect(renderArtifacts([artifact(1, [1, 4])])).toStartWith('a.html: version 1 (versions: 1, 4)\n');
});
