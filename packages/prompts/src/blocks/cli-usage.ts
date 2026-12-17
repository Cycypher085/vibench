// The working session's CLI instructions and the read command reference used by the CLI itself.

import type { VersionState } from '@vibench/http';

/**
 * What a session's note adds after the commands (session-note.ts followUpUsage): an issue with
 * comments, how many and when the latest was written (an ISO time), so the agent reads them first; a
 * plan mode session is reminded that Vibench keeps its plan; one that may submit a plan, on an issue
 * that has one, learns its latest version and where it stands, and that it changes the plan only
 * when the user asks.
 */
export interface FollowUpUsage {
  comments?: { count: number; latestAt: string };
  planMode?: boolean;
  /** executedIn: for an executed version, the number of its execution session among the issue's sessions; null until that session exists. */
  latestPlan?: { version: number; state: VersionState; executedIn?: number | null };
}

/** What the note says in place of the commands when the session cannot use the command line. */
export const CLI_UNAVAILABLE =
  'The vibench command line is not available in this session: Vibench has no server address this device can reach. To look back at an earlier session, read its transcript file listed above.';

/** CLI path and rules for a working session. Reporter write usage is separate. */
export function cliUsage(cli: string | null, usage: FollowUpUsage = {}): string {
  if (cli === null) return CLI_UNAVAILABLE;
  return [
    `Use ${cli} for anything about this Vibench issue or others in this project, including their plans, sessions, verifications, Code Reviews, artifacts and comments. Look up issue background and earlier sessions there first. Use the commands named here directly. Only when you need another command, run \`${cli} skill\` for usage or \`${cli} --help\` for every command and option.`,
    '',
    `${cli} issue — this issue as it stands: status, description and additional acceptance requirements`,
    `${cli} sessions — this issue's sessions: how each one stands and its summary`,
    `${cli} session <n> — session n's first message and its last turn: the user's message and the agent's reply`,
    `${cli} session <n> --transcript — session n's whole conversation, turn by turn; add --tools for every tool call, --turns N-M for some of the turns`,
    `${cli} tree — this issue's materials as they are now: add --type attachment|plan|artifact|verification|review for one kind, --full for the files of each submission. Read one with issue (attachments), plan show --version N, artifact --version N -- <name>, or submission verification|review --number N`,
    'Add --issue N to sessions, session or tree, or write issue N, to read another issue.',
    '',
    `${cli} comment --issue N --text <text> — leave a comment on an issue in this project`,
    'When your work affects another issue in this project, leave a comment there without waiting to be asked: you changed a decision it depends on, did part of its work, or found something it should take on. Its later sessions are told to read its comments. Say what changed and what it means for that issue.',
    `${cli} issue create --title <title> --description <text> [--attach <path>] — create a draft in this project. See ${cli} --help for image references.`,
    'Create a draft when the user asks. If you discover work outside this issue, suggest it in your reply and wait for their approval before creating it. After creating a draft, tell the user its issue number.',
    ...(usage.comments
      ? [
          '',
          `This issue has ${usage.comments.count} ${usage.comments.count === 1 ? 'comment' : 'comments'}, the latest at ${usage.comments.latestAt}. Read them with ${cli} comments before you start.`,
        ]
      : []),
    ...(usage.planMode
      ? [
          '',
          'Vibench keeps the plan you write here with the issue and sends its full text to the session that executes it. Unless the user asks for it, do not add a step that saves the plan into the project (such as kb/plans/), and do not offer to.',
        ]
      : []),
    ...(usage.latestPlan ? ['', latestPlanLine(cli, usage.latestPlan)] : []),
  ].join('\n');
}

/**
 * Where the issue's plan stands, then when to change it. An executed plan may have been carried out in
 * part (stages), so the line only says the user approved it, and points to show for reading; download
 * is for changing it, which the user has to ask for.
 */
function latestPlanLine(cli: string, plan: NonNullable<FollowUpUsage['latestPlan']>): string {
  const at = `This issue's plan is at version ${plan.version}`;
  const stands =
    plan.state === 'executed'
      ? `${at}, and the user approved it for execution${plan.executedIn ? ` in session #${plan.executedIn}` : ''}. Use ${cli} plan show to view it.`
      : plan.state === 'pending'
        ? `${at}, waiting for the user's review.`
        : `${at}.`;
  return `${stands} Change the plan only when the user asks you to: run ${cli} plan download, edit the file it writes, and end your turn with it ready for review; Vibench submits it as the next version.`;
}

/** A read command of the vibench command line: how it is written after the command's path, and what it reads. */
export interface ReadCommand {
  usage: string;
  description: string;
  /** Full CLI help when an option is omitted from the session skill. */
  help?: Pick<ReadCommand, 'usage' | 'description'>;
}

/** Shared reference for the CLI's skill and full help. */
export const READ_COMMANDS: ReadCommand[] = [
  { usage: 'issues', description: 'all issues in this project: number, status and title; marks this issue' },
  { usage: 'issue [N]', description: 'the issue: title, description, additional acceptance requirements and status; for a worktree issue also its task branch, target branch and directory' },
  {
    usage: 'tree [--full] [--type <type>]',
    description: "the issue's materials by kind: attachments, plan versions, artifact submissions, verifications and Code Reviews, with how many files each has; --full lists the files, an artifact's with its version; --type takes attachment, plan, artifact, verification or review",
  },
  { usage: 'sessions', description: "the issue's sessions by number, marking the main one and this one" },
  { usage: 'session <n>', description: "session n: its first message, last turn (the user's message and the agent's reply), number of turns, summary, transcript file, start and end" },
  { usage: 'session <n> --messages <N>', description: 'the last N messages of session n (up to 200): what was sent to the agent, its text, and one line per tool call' },
  {
    usage: 'session <n> --transcript [--turns <range>] [--tools]',
    description: 'the whole conversation by turn: messages sent to the agent and its text, with a count of tool calls per turn; --tools lists each call in one line; --turns takes N, N-M or N-',
  },
  { usage: 'plan [--version <N>]', description: "plan overview: version, state, size and every version's annotations, overall comment and the user's decision; default latest" },
  { usage: 'plan show [--version <N>]', description: 'the full plan text, exactly as saved; default latest' },
  {
    usage: 'plan download [--version <N>]',
    description: 'save the plan to a file for editing; protects unsubmitted changes',
    help: { usage: 'plan download [--version <N>] [--force]', description: 'save the plan to a file for editing; protects unsubmitted changes unless --force is given' },
  },
  { usage: 'submission verification [--number <N>]', description: 'a verification, its full report, verification plan (older verifications only) and evidence paths; default latest, lists every verification' },
  { usage: 'submission review [--number <N>]', description: 'a Code Review, its full report and evidence paths; default latest, lists every Code Review' },
  { usage: 'artifacts', description: 'latest version of every artifact, with its submission, session and local file path' },
  {
    usage: 'artifact [--version <N>] [--] <name>',
    description: 'one artifact and its versions; quote names with spaces, and put -- before a name that starts with - or is upload',
  },
  { usage: 'activity [--last <N>]', description: 'recent activity, oldest first; default 50, up to 200' },
  { usage: 'comments', description: "the issue's comments, oldest first: who wrote each, when, and the text" },
];

/** How a read command reads another issue of the project, after the table. */
export const READ_OTHER_ISSUE =
  'Add --issue N to sessions, session, plan (including show and download), submission, artifacts, artifact, tree, activity or comments to read another issue in this project; put it before a --. Write numbers without # (the shell treats # as a comment).';
