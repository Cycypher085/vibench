import type { PromptVariable } from '@vibench/http';
import type { PromptValues } from '../render.ts';

/**
 * The first message of a merge session (PRD "合并"), rendered with the issue's values. Not written
 * by the user unless they change it: one of the texts the server puts together, listed in
 * AGENTS.md under 用户写的内容原样发送. The timeline marks the message as the server's (origin merge).
 * Lines are not wrapped: the prompts page shows them in a text box.
 */
export const MERGE_PROMPT_DEFAULT = [
  'You are in the {{phase}} phase of Vibench issue {{issueId}}: {{issueTitle}}',
  'The work is in the git worktree `{{workdir}}`, on branch `{{branch}}`. Merge it into `{{target}}`, the branch checked out in the project directory `{{projectPath}}`.',
  'Transcript of the session before this one: {{previousTranscript}}',
  'Stay in this worktree. Never `cd` into the project directory; run every command there as `git -C "{{projectPath}}" <command>`.',
  '',
  "1. Commit any uncommitted changes in this worktree, with messages you write yourself, following the repository's commit conventions.",
  '2. Rebase onto {{target}}: `git rebase {{target}}`. Resolve conflicts by keeping the intent of both sides; if you cannot tell what the right result is, ask the user.',
  '3. If rebase had conflicts, use `vibench issue`, `vibench plan show`, and `vibench submission verification` (full reports and evidence paths; exact CLI usage is in the session instructions) to understand the intended behavior and previous verification. Check whether a submission was invalidated before relying on it. Resolve conflicts with both sides in mind, then verify only the features affected by the conflicted files; do not repeat full verification. Save a report and key screenshots for behavior verification. If conflicts only affect documentation, lockfiles or generated files without changing behavior, you may skip verification, but explain why. Without conflicts, do not repeat verification.',
  "4. Run the checks the repository's instructions require. Fix failures in this worktree and commit the fixes.",
  '5. Only merge when repository checks pass and any behavior verification passes or only needs human confirmation. If checks or verification fail, do not merge; stop and explain the failure. List any human confirmation items in your report. Check that the project directory is on {{target}} (`git -C "{{projectPath}}" symbolic-ref --short HEAD` prints {{target}}) and that {{target}} has not moved since step 2 (`git -C "{{workdir}}" merge-base --is-ancestor {{target}} {{branch}}` exits 0; if it exits 1, go back to step 2). Then merge: `git -C "{{projectPath}}" merge --no-ff --no-edit {{branch}}`. This keeps every commit and adds a merge commit.',
  '',
  'If the project directory is on another branch, or git refuses the merge because of uncommitted changes there, stop and ask the user; do not stash, commit or discard those changes. Apart from the merge itself, never modify the project directory. Never force-push, never delete branches, never touch other worktrees, and do not remove this worktree.',
  '6. Finish with a report: merged or not, the merge commit, whether rebase had conflicts and in which files, the checks and behavior verification you ran (or why you skipped verification), their results, report and screenshot paths, and any items needing human confirmation.',
  'After the merge, this session goes on in this worktree: make any further changes you are asked for in `{{workdir}}` and commit them to `{{branch}}` (that is "the current branch"), never in the project directory or on {{target}}. The next merge brings them into {{target}}.',
].join('\n');

export const MERGE_VARIABLES: PromptVariable[] = [
  { name: 'issueId', description: 'Issue 的 ID' },
  { name: 'issueNumber', description: 'Issue 在项目内的序号，从 1 开始' },
  { name: 'phase', description: '阶段名，合并时是 merge' },
  { name: 'issueTitle', description: 'Issue 的标题' },
  { name: 'issueDescription', description: 'Issue 的描述，原样代入' },
  { name: 'extraRequirements', description: 'Issue 的额外验收要求，没有时为空' },
  { name: 'branch', description: '实际任务分支，例如 vibench/12 或 vibench/12-2' },
  { name: 'target', description: '目标分支：建 worktree 时项目目录所在的分支，合并到这里' },
  { name: 'workdir', description: 'Issue 的工作目录，也就是 worktree 的路径' },
  { name: 'projectPath', description: '项目目录' },
  { name: 'previousTranscript', description: '上一条会话的记录文件路径，没有时为空' },
];

/** What the preview shows when no issue is chosen. */
export const MERGE_SAMPLE: PromptValues = {
  issueId: 'iss_01EXAMPLE',
  issueNumber: '12',
  phase: 'merge',
  issueTitle: '给项目加上登录接口',
  issueDescription: '在 /api/auth 下加一个用户名和密码登录的接口。',
  extraRequirements: '登录成功返回 token，用户名或密码不对返回 401。',
  branch: 'vibench/12',
  target: 'main',
  workdir: '/Users/me/.vibench/worktrees/demo/12',
  projectPath: '/Users/me/Code/demo',
  previousTranscript:
    '/Users/me/.claude/projects/-Users-me--vibench-worktrees-demo-12/3f2a9c1e.jsonl',
};
