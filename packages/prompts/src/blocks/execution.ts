import type { PromptValues } from '../render.ts';
import { type IssueFacts, issueNumber } from './facts.ts';

// Executing the plan: the planning session ends and a new one starts with full permissions. Its
// first message starts word for word as what the terminal of Claude Code 2.1.283 sends for "Yes,
// clear context and bypass permissions" (kb/notes/2026-09-30-clear-context-and-run-plan.md), up to
// the transcript sentence; after it, a blank line and FINISH_REPORT, which is Vibench's own:
//
//     'Implement the following plan:\n\n' + plan + '\n\nIf you need specific details … at: ' + path
//       + '\n\n' + FINISH_REPORT
//
//   - plan is the content of the version, which is input.plan of its request exactly; path the
//     planning session's record of claude.
//   - Without a path (a dispatcher that did not report one, an execution on another device) the
//     transcript sentence and the blank line before it are left out: the plan is followed by the
//     blank line and FINISH_REPORT.
//
// The default execute prompt (defaults/execute.ts) renders to it with executionValues (sessions/execute.ts);
// test/execution.test.ts checks the terminal's part against the recording.

/**
 * What the execute prompt asks of the session's last reply, after the plan: what it ran to check the
 * work, what it did not verify, and the commit (kb/plans/2026-11-24-verification-habits-in-prompts.md).
 * Not the terminal's words.
 */
export const FINISH_REPORT =
  'When you finish, end your last reply with: what you ran to check the work and what it showed, what you did not verify, and the commit that holds the work (or that it is not committed).';

export const TRANSCRIPT_SENTENCE =
  'If you need specific details from before exiting plan mode (like exact code snippets, error messages, or content you generated), read the full transcript at: ';

/**
 * {{planTranscriptNote}} of the execute prompt: a blank line, TRANSCRIPT_SENTENCE and the planning
 * session's transcript; nothing without one.
 */
function planTranscriptNote(transcriptPath: string | null): string {
  return transcriptPath ? '\n\n' + TRANSCRIPT_SENTENCE + transcriptPath : '';
}

/** The execute prompt's values: the plan, the planning session's transcript (null when unknown), and the issue. */
export function executionValues(issue: Pick<IssueFacts, 'id' | 'number' | 'title'>, plan: string, transcriptPath: string | null): PromptValues {
  return { issueId: issue.id, issueNumber: issueNumber(issue), issueTitle: issue.title, plan,
    planTranscript: transcriptPath, planTranscriptNote: planTranscriptNote(transcriptPath) };
}
