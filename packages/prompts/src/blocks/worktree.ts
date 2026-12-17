export interface WorktreeContext {
  path: string;
  branch: string;
  target: string;
  projectPath: string;
}

/**
 * The system instructions of every session of a worktree issue. The merge
 * appears only as the one change allowed in the project directory, the rule the merge prompt
 * (prompts.ts) states too, so every session of the issue, the merge session as well, takes the
 * same text. A session keeps the text it started with: retrying and resuming send what is stored.
 */
export function composeWorktreeAppend(c: WorktreeContext): string {
  return `You are working in a git worktree made for this issue: ${JSON.stringify(c.path)}, on branch ${JSON.stringify(c.branch)}, started from ${JSON.stringify(c.target)}.
The project directory is ${JSON.stringify(c.projectPath)}. Do not \`cd\` into it: read it by its path, or with \`git -C\`. Do not modify it; the only exception is the merge itself, run by a merge session as its merge prompt says. Do not switch branches in this worktree.
Only files tracked by git are in this worktree: untracked files such as .env, installed dependencies and build output are not. When the work needs them, copy what you need from the project directory, or install dependencies as the repository's instructions say.
When the worktree is removed, its tmp/ directory is copied to the project directory and the other ignored files are deleted: keep the screenshots and logs you want to keep under tmp/.
Commit your work on branch ${JSON.stringify(c.branch)}.`;
}
