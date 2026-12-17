import type { SessionSource } from '@vibench/http';
import { type IssueFacts, type SessionFacts, issueNumber } from '../blocks/facts.ts';
import { reportUsage } from '../blocks/report-usage.ts';
import {
  LOCATOR_REPLIES,
  LOCATOR_TOOLS,
  reporterReplies,
  reporterTools,
  sessionKind,
  turnChanges,
  type TurnWindow,
  type GitChanges,
} from '../blocks/reporter.ts';
import { shownTitle } from '../blocks/session-note.ts';
import { REPORTER_PROMPT_DEFAULT, REPORTER_SAMPLE } from '../defaults/reporter.ts';
import { NONE, type PromptValues, renderPrompt } from '../render.ts';
import type { Message } from './message.ts';

// The first message of the Reporter, the side agent that reports on a session's completed turn
// (kb/docs/agent-messages.md「Server 代发的整条消息」): the issue, the session and what it was told,
// replied and called in the turn, the command line with the report command for that kind of session
// (blocks/report-usage.ts). No timeline shows it, so it has no origin.

/** The session reported on. */
export interface ReportedSession extends SessionFacts {
  source: SessionSource;
  purpose: 'planning' | 'design' | null;
  /** Whether its Reporter may submit a plan (the server's canSubmitPlan). */
  canSubmitPlan: boolean;
  /** Device-local directories allowed only for the plan file. */
  planRoots?: string[];
  /**
   * The completed turn, oldest first: what the user sent in it, its replies and its tool calls. Only
   * the last LOCATOR_REPLIES replies and LOCATOR_TOOLS tool calls are shown.
   */
  turn: {
    timeWindow: TurnWindow | null;
    transcript: { session: number; turn: number };
    toolCount: number;
    messages: string[];
    replies: string[];
    tools: { name: string; summary: string }[];
  };
}

export interface ReporterInput {
  kind: 'reporter';
  changes?: GitChanges;
  issue: IssueFacts;
  planVersion: number | null;
  /** null in a preview for an issue that has no session yet: the sample's session, in the project directory. */
  session: ReportedSession | null;
  projectPath: string;
  /** Where the command line runs on the session's device; null when it cannot be used there (only a preview). */
  cli: string | null;
  /** The user's Reporter prompt; the default without one. */
  template?: string;
}

/** Where a preview says the command line is when the device cannot use it. */
const USUAL_CLI = '~/.vibench/bin/vibench';

export function composeReporter(input: ReporterInput): Message {
  return { text: renderPrompt(input.template ?? REPORTER_PROMPT_DEFAULT, reporterValues(input)), images: [], origin: null };
}

function reporterValues(input: ReporterInput): PromptValues {
  const { issue, session } = input;
  const issueValues = {
    issueId: issue.id, issueNumber: issueNumber(issue), issueTitle: issue.title, issueDescription: issue.description,
    extraRequirements: issue.extraRequirements ?? NONE,
  };
  if (session === null) return { ...REPORTER_SAMPLE, ...issueValues, cwd: input.projectPath };
  const cli = input.cli ?? USUAL_CLI;
  return {
    ...issueValues,
    planVersion: input.planVersion === null ? NONE : `version ${input.planVersion}`,
    sessionKind: sessionKind(session),
    sessionName: session.name,
    transcriptPath: session.transcriptPath,
    firstMessage: session.prompt,
    turnMessages: session.turn.messages.join('\n\n'),
    cli,
    reportUsage: reportUsage(cli, session.source, { purpose: session.purpose, plan: session.canSubmitPlan, planRoots: session.planRoots }),
    cwd: session.cwd,
    sessionTitle: shownTitle(session),
    // The whole Goal: the title is written from it when the session has no title yet.
    sessionGoal: session.goal ?? NONE,
    hasSessionTitle: session.title === null ? 'false' : 'true',
    lastReplies: reporterReplies(session.turn.replies.slice(-LOCATOR_REPLIES)),
    recentTools: reporterTools(session.turn.tools.slice(-LOCATOR_TOOLS), {
      total: session.turn.toolCount,
      command: `${cli} session ${session.turn.transcript.session} --transcript --turns ${session.turn.transcript.turn}- --tools`,
    }),
    turnChanges: ['start', 'execute', 'manual'].includes(session.source)
      ? turnChanges(session.turn.timeWindow, input.changes)
      : '',
  };
}
