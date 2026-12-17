import type { Issue, IssueCore, IssueRun, IssueState } from '@/lib/api/types.ts';

// The stories, the pretend server and the tests hold issues as API 108 sends them: the issue's own
// fields at the top, its execution in `run`, its column in `board`. This world only has issues whose
// own state goes with their execution (kb/plans/2026-12-09-deck/issue-decoupling.md「第 8 节」, the
// diagonal): what the server's closeIssue and reopenIssue do when an execution ends or is reopened.

/** Changes to an issue, or what a factory is given: the issue's own fields, and any of `run` and `board`. */
export type IssueChanges = Partial<IssueCore> & {
  run?: Partial<IssueRun>;
  board?: Issue['board'];
  revision?: string;
};

/** The issue's own state that goes with an execution status. */
function stateOfStatus(status: string): IssueState {
  return status === 'done' ? 'done' : status === 'cancelled' ? 'dropped' : 'open';
}

/**
 * The issue with the changes, `run` and `board` merged field by field. What they leave out follows,
 * as on the diagonal: a new execution status sets the issue's state, one of the two ends (the
 * issue's, the execution's) given alone sets the other, a new `updatedAt` the view's revision.
 */
export function withChanges(held: Issue, changes: IssueChanges): Issue {
  const { run: runChanges, board: boardChanges, ...own } = changes;
  const run: IssueRun = { ...held.run, ...runChanges };
  const runEnded = runChanges !== undefined && 'endedAt' in runChanges;
  return {
    ...held,
    ...own,
    run: own.endedAt !== undefined && !runEnded ? { ...run, endedAt: own.endedAt } : run,
    board: { ...held.board, ...boardChanges },
    state: own.state ?? (runChanges?.status !== undefined ? stateOfStatus(run.status) : held.state),
    endedAt: own.endedAt !== undefined ? own.endedAt : runEnded ? run.endedAt : held.endedAt,
    revision: changes.revision ?? own.updatedAt ?? held.revision,
  };
}
