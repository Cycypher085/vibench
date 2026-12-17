import type { AgentIssueTree } from '@vibench/http';
import { type FollowUpUsage, cliUsage } from '../blocks/cli-usage.ts';
import { type IssueFacts, issueNumber } from '../blocks/facts.ts';
import { emptyTree, renderIssueTree } from '../blocks/issue-tree.ts';
import { type EarlierSession, NO_EARLIER, earlierLine, joinAppend, shownTitle } from '../blocks/session-note.ts';
import { type WorktreeContext, composeWorktreeAppend } from '../blocks/worktree.ts';
import { SESSION_NOTE_DEFAULT } from '../defaults/session-note.ts';
import { renderPrompt } from '../render.ts';

// The system instructions of a session (kb/docs/agent-messages.md「系统说明」), not a message: the
// worktree instructions (the placement note), then the session note, a blank line
// between them. Each block is made once, when the session is made, and kept on it; a retry or a
// resume sends what is kept, joined by systemAppend.

/** The session note's input: the issue, the session it is for, the sessions before it, the command line. */
export interface SessionNoteInput {
  issue: Pick<IssueFacts, 'id' | 'number' | 'title'>;
  /** The project the issue is in: an issue about another project is the user's mistake to ask about. */
  project: { name: string };
  /**
   * The session the note is for: its name, its title, its Goal and its first message (which stand in
   * for a missing title, shownTitle) and its device (earlier transcripts elsewhere cannot be read from there).
   */
  session: { name: string; title: string | null; goal?: string | null; prompt: string; deviceId: string };
  /** Every session of the issue before it, oldest first. */
  earlier: EarlierSession[];
  /** Where it runs the command line; null when it cannot use it. */
  cli: string | null;
  /** What the note adds after the read commands (the server's followUpUsage). */
  usage: FollowUpUsage;
  /**
   * The issue's materials when the session is created, every kind, without full ({{issueMaterials}}).
   * Absent: an issue with none, as for a preview of an issue not saved yet.
   */
  materials?: AgentIssueTree;
  /** The user's session note prompt; the default without one. */
  template?: string;
}

export function composeSessionNote(input: SessionNoteInput): string {
  const { issue, session, earlier } = input;
  return renderPrompt(input.template ?? SESSION_NOTE_DEFAULT, {
    issueId: issue.id,
    issueNumber: issueNumber(issue),
    issueTitle: issue.title,
    projectName: input.project.name,
    sessionIndex: String(earlier.length + 1),
    sessionName: session.name,
    sessionTitle: shownTitle(session),
    previousSessions: earlier.length
      ? earlier.map((held, index) => earlierLine(held, index + 1, session.deviceId)).join('\n')
      : NO_EARLIER,
    issueMaterials: input.materials ? renderIssueTree(input.materials) : emptyTree(issue.number, null),
    cliUsage: cliUsage(input.cli, input.usage),
  });
}

/** A session in the worktree of a worktree issue: made afresh for every new session, from the worktree as it is then. */
export interface WorktreePlacement extends WorktreeContext {
  kind: 'worktree';
}

export function composePlacementNote(placement: WorktreePlacement): string {
  return composeWorktreeAppend(placement);
}

/** The system instructions sent with a start or a resume: the placement note, then the session note; undefined for neither. */
export function systemAppend(parts: { placement: string | null; note: string | null }): string | undefined {
  return joinAppend(parts.placement, parts.note);
}

/**
 * The system instructions of a new session, as composeLaunch takes them: the placement note as the
 * session will keep it, and the session note's input but for the first message, which is the one
 * composeLaunch composes.
 */
export interface SystemInput {
  placement: string | null;
  note: Omit<SessionNoteInput, 'session'> & { session: Omit<SessionNoteInput['session'], 'prompt'> };
}
