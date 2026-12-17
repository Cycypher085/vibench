import type { PromptVariable } from '@vibench/http';
import type { PromptValues } from '../render.ts';
import { GOAL_SCOPE } from './template.ts';
import { VERIFICATION_SAMPLE, VERIFICATION_VARIABLES } from './verification.ts';

/** First message of a Code Review session; user text is substituted once, without rewriting. */
export const REVIEW_PROMPT_DEFAULT = [
  'You are the Code Review session of Vibench issue {{issueId}}: {{issueTitle}}',
  'This is Code Review session #{{reviewNumber}} of the issue. Work in `{{workdir}}`.',
  'The session that requested this review: {{requesterName}} ({{requesterTitle}})',
  'Its transcript: {{requesterTranscript}}',
  'Its summary: {{requesterSummary}}',
  'Its latest report: {{requesterReport}}',
  '',
  GOAL_SCOPE,
  "1. Read the issue description and additional acceptance requirements below, the full latest plan with `vibench plan show` and its annotations and user decisions with `vibench plan` (use the full command path in your system instructions), and the requesting session's transcript and summary.",
  "2. Review the changes for this issue: correctness, missing cases, compliance with the project conventions, and whether the changed behavior has a test that would fail without the change. Worktree base commit: {{baseCommit}}. When it is empty, identify this issue's commits from the requesting session's transcript and `git log`; do not assume unrelated changes belong to this issue.",
  '3. Fix only problems you understand with confidence, run the relevant tests and commit the fixes. Describe uncertain problems in the report without changing them.',
  '4. Write a markdown report: whether the changed behavior has such a test, what you found, what you fixed, and what you did not fix and why. Label each finding must fix, minor or pre-existing. A pre-existing problem was there before this issue\'s changes: report it, do not fix it and do not count it against the change. Keep the report and evidence files somewhere that will not be cleaned up before the issue ends, such as the project tmp/ directory.',
  '5. Finish by giving the report’s full path, then end the turn. Do not upload it yourself; Vibench will collect it.',
  '',
  'Issue description:',
  '{{issueDescription}}',
  '',
  'Additional acceptance requirements:',
  '{{extraRequirements}}',
].join('\n');

export const REVIEW_VARIABLES: PromptVariable[] = [
  ...VERIFICATION_VARIABLES.filter((variable) => !['verificationNumber', 'planVersion', 'reviewReport'].includes(variable.name))
    .map((variable) => ({ ...variable, description: variable.description.replaceAll('验证', 'Code Review') })),
  { name: 'baseCommit', description: 'worktree 创建时的提交；主分支 Issue 为空' },
  { name: 'reviewNumber', description: '这是 Issue 的第几条 Code Review 会话，从 1 开始' },
];

/** What the preview shows when no issue is chosen. */
export const REVIEW_SAMPLE: PromptValues = Object.fromEntries([
  ...Object.entries(VERIFICATION_SAMPLE).filter(([name]) => !['verificationNumber', 'planVersion', 'reviewReport'].includes(name)),
  ['baseCommit', ''],
  ['reviewNumber', '1'],
]);
