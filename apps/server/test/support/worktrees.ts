import { issueWorktrees } from '../../src/db/schema.ts';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import type { TestServer } from './harness.ts';
const ROOT = '/Users/me/.vibench/worktrees/demo';
export const BASE = 'c'.repeat(40);
export const worktreePath = (branch: string) => `${ROOT}/${branch.replaceAll('/', '-')}`;

/** Answers worktree.create the way the dispatcher does: one directory per branch, off main. */
export function makesWorktrees(dispatcher: FakeDispatcher): void {
  dispatcher.on('worktree.create', (c) => ({
    kind: 'result',
    name: c.name,
    ok: true,
    payload: {
      path: c.payload.path ?? worktreePath(c.payload.branch),
      branch: c.payload.branch,
      target: c.payload.base ?? 'main',
      baseCommit: BASE,
      createdBranch: true,
    },
  }));
}

/** The worktree row as an issue that has not started yet would get it. */
export function insertWorktree(server: TestServer, issueId: string, deviceId: string, changes: Record<string, unknown> = {}) {
  const now = server.clock.now().toISOString();
  server.runtime.db
    .insert(issueWorktrees)
    .values({
      issueId,
      deviceId,
      path: worktreePath(`vibench/${issueId}`),
      branch: `vibench/${issueId}`,
      target: 'main',
      baseCommit: BASE,
      createdAt: now,
      updatedAt: now,
      ...changes,
    })
    .run();
}

