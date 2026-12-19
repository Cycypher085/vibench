import type { AgentComment, AgentIssue, AgentIssueTree, IssueState } from '@vibench/http';

export function composeDeckStart(numbers: readonly number[], text: string) {
  if (!numbers.length) return { text, prefixEnd: 0, userTextStart: 0 };
  const prefix = `Work on #${numbers.join(', #')}.`;
  const start = text.length ? prefix + '\n\n' : prefix;
  return { text: start + text, prefixEnd: prefix.length, userTextStart: start.length };
}

export type DeckIssueRef = { number: number; title: string; state: IssueState };
export type DeckIssueListInput = DeckIssueRef & { updatedAt: string; attention?: string | null };
export type DeckIssueHistory =
  | { at: string; kind: 'coordinator_started' | 'coordinator_ended'; title: string | null; reopened?: boolean }
  | { at: string; kind: 'state_changed'; from: IssueState; to: IssueState; by?: string };
export type DeckIssueInput = DeckIssueRef & {
  description: string;
  extraRequirements: string | null;
  workspace: AgentIssue['workspace'];
  worktree: AgentIssue['worktree'];
  dependsOn: readonly DeckIssueRef[];
  history: readonly DeckIssueHistory[];
};

const handoff = 'When you judge this round of work is wrapping up, comment on every Issue you worked on or affected. Say what you did, the result and where you left off, even if the work is unfinished.';

export function deckCoordinatorBackground(project: string, cwd: string, device: string, git: boolean) {
  const warning = git ? '' : ' The project directory is not a git repository. Do not create a repository or use worktrees in it.';
  return `Vibench project: ${project} at ${cwd} on ${device}.${warning} An Issue tracks work in Vibench. “#N” or “issue N” refers to this project's Issue N. Use the Issue tools only for this project. Read the Issue and its comments before you start. ${handoff}`;
}

export const deckIssueToolText = {
  comment: `Comment on Issue #N in this project without changing its state. ${handoff}`,
  text: 'Comment text, not blank, at most 8192 characters.',
  create: 'Record new work in this project as an open Issue on your own initiative. Report the new #N. This neither starts work nor adds the Issue to this Coordinator. Only Workers can attach files. Create up to 10 Issues per session.',
  title: 'Issue title, not blank.',
  description: 'Describe the work. Required, not blank.',
  attachments: 'File paths on your device, up to 20 files of at most 16 MiB each.',
  created: (n: number) => `Created #${n} (open). Report #${n} to the user. Work has not started and the Issue was not added to this Coordinator.`,
  commented: (n: number) => `Commented on #${n}.`,
  timeout: 'Reading attachments timed out. No Issue was created.',
  blank: 'Issue title and description must not be blank.',
  unreadable: (path: string, reason: string) => `Cannot attach ${path}: ${reason}`,
  list: 'List Issues in this project with their states, any execution awaiting user attention and the last update.',
  status: 'Filter by Issue state (open, done or dropped). Omit to list all states.',
  read: 'Read an Issue in this project, including its history, comments and materials directory. Read the Issue and its comments first to see where work left off. If the Issue or comments are too large, the Router should pass the device path to a Worker to read the full text.',
  issue: 'Issue number in this Vibench project (#N as the integer N).',
  file: 'Read one material from an Issue in this Vibench project. A device path means the content was too large or requires a file viewer and is not included. The Router should pass that path to a Worker to open.',
  path: 'Copy the exact material path from read_issue, e.g. plan/v1.',
  missing: (n: number) => `This project has no Issue #${n}. Use list_issues to see its Issues.`,
  noMaterial: (n: number) => `Issue #${n} has no such material. Use read_issue for its current paths.`,
  failed: (reason: string) => `Could not deliver this material to the device. ${reason}`,
  delivered: (path: string) =>
    `Content omitted (large text or file). Router: pass this device path to a Worker: ${path}`,
  comments: (total: number, path: string) =>
    `Comments: ${total} total. Too large to include in full. Router: pass this path to a Worker for all comments: ${path}\nLatest comments that fit (oldest first):`,
  limit: 'This session has already created 10 Issues. No Issue was created.',
  invalidStatus: 'Only open, done and dropped are valid Issue states. Call list_issues without a filter to read the current states.',
  setState: `Set the state of any Issue in this project, including one outside this Coordinator. No user confirmation is needed. Closing an Issue removes work still in the queue and leaves any active execution running. ${handoff}`,
  state: 'Use done when finished, dropped when deciding against the work, or open to continue work or correct a closure.',
  stateSet: (n: number, state: IssueState, changed: boolean) => {
    const result = changed ? `Set #${n} to ${state}.` : `#${n} is already ${state}. No change.`;
    const next = state === 'open'
      ? 'Read the Issue and its comments before continuing. Opening it does not start execution.'
      : 'Leave a comment with the outcome when you wrap up. Use open to resume work.';
    return `${result} ${next}`;
  },
  claiming: (n: number) => `Cannot close #${n} while its queued work is starting. Read the Issue again before retrying.`,
};

export function deckIssueList(rows: readonly DeckIssueListInput[]) {
  if (!rows.length) return 'No matching Issues in this project.';
  const lines = rows.map(row => {
    const attention = row.attention ? ' execution awaiting user: ' + row.attention : '';
    return `#${row.number} ${row.title.replace(/[\r\n]/g, ' ')} [${row.state}]${attention} updated ${row.updatedAt}`;
  });
  return lines.join('\n') + '\nUse read_issue for details and comments.';
}

function historyLine(event: DeckIssueHistory) {
  if (event.kind === 'state_changed') {
    return `- ${event.at} ${event.from} → ${event.to}${event.by ? ' by ' + event.by : ''}`;
  }
  const name = event.title ? `Coordinator “${event.title}”` : 'Coordinator';
  const action = event.kind === 'coordinator_ended' ? 'ended' : event.reopened ? 'reopened' : 'started';
  return `- ${event.at} ${name} ${action}`;
}

export function coordinatorAuthorName({ title, worker }: Extract<AgentComment['author'], { type: 'coordinator' }>) {
  const name = title ? `Coordinator『${title}』` : 'Coordinator ';
  return `${name}的 ${worker === null ? 'Router' : 'Worker ' + worker}`;
}

function commentLine({ at, author, text, action }: AgentComment) {
  const who =
    author.type === 'user'
      ? 'User'
      : author.type === 'coordinator'
        ? coordinatorAuthorName(author)
        : author.type === 'client'
          ? author.name
          : `#${author.issueNumber} ${author.sessionName}${author.sessionIndex === null ? '' : ' (' + author.sessionIndex + ')'}`;
  return `${at} ${who}${action ? ' [' + action + ']' : ''}\n${text}`;
}

export function coordinatorComments(comments: AgentComment[]) {
  return comments.map(commentLine);
}

export function deckIssue(
  issue: DeckIssueInput,
  comments: string[],
  tree: AgentIssueTree,
  paths: string[],
  notice?: string,
) {
  const { worktree, dependsOn } = issue;
  const states = new Map(tree.plan?.map((p) => ['plan/v' + p.version, p.state]));
  for (const batch of tree.artifacts?.submissions ?? []) {
    if (batch.title) states.set('artifacts/' + batch.number, batch.title.replace(/[\r\n]/g, ' '));
  }
  for (const prefix of ['verifications', 'reviews'] as const) {
    for (const group of tree[prefix] ?? []) {
      const mark = [group.verdict, group.invalidated ? 'invalidated' : null].filter(Boolean).join(', ');
      if (mark) states.set(`${prefix}/${group.number}`, mark);
    }
  }
  const directory = paths.map((path) => {
    const state = states.get(path.split('/').slice(0, 2).join('/'));
    return '- ' + path + (state ? '\t' + state : '');
  });
  return [
    `#${issue.number} ${issue.title} [${issue.state}]`,
    'Workspace: ' + issue.workspace,
    worktree && `Worktree: ${worktree.path} (${worktree.branch} → ${worktree.target})`,
    'Depends on: ' + (dependsOn.map((d) => `#${d.number} ${d.title} [${d.state}]`).join(', ') || 'none'),
    'Description:\n' + issue.description,
    issue.extraRequirements && 'Extra acceptance requirements:\n' + issue.extraRequirements,
    ...(issue.history.length ? ['Issue history (oldest first):', ...issue.history.map(historyLine)] : []),
    notice ?? `Comments (oldest first): ${comments.length}`,
    ...comments,
    paths.length ? 'Materials (copy a path into read_issue_file):' : 'No materials.',
    ...directory,
  ]
    .filter((s) => s !== null)
    .join('\n');
}

export function coordinatorPlan(
  state: string,
  body: string,
  annotations: { quote: string; comment: string }[],
  comment: string | null,
) {
  return [
    `Plan [${state}]`,
    body,
    ...annotations.map((a) => `On “${a.quote}”: ${a.comment}`),
    ...(comment === null ? [] : ['Comment: ' + comment]),
  ].join('\n');
}
