import { NONE, type PromptValues } from '../render.ts';
import type { SessionFacts } from './facts.ts';
import { shownTitle } from './session-note.ts';
import { SUMMARY_NOT_FOUND, summaryNotFoundYet } from './summary.ts';

// The session that asked for a Code Review or a verification (the requester), as those two prompts show
// it: its name and title, its transcript, its summary, its latest report and where it worked.

export interface Requester extends SessionFacts {
  /** The conclusion of its latest report that took effect; null without one. */
  report: string | null;
  /** Its summary file, the full path; null while it is not found yet. */
  summaryPath: string | null;
  /** Its number in the issue, from 1: how the command line reads it once its summary is found. */
  index: number;
  /** Where the command line runs on its device; null when it cannot be used there. */
  cli: string | null;
}

/**
 * The requester's values of the Code Review and verification prompts. Without one (a preview for an
 * issue that has no session yet) the report says None. and the rest is empty.
 */
export function requesterValues(requester: Requester | null): PromptValues {
  if (requester === null)
    return { requesterReport: NONE, requesterName: null, requesterTitle: null, requesterTranscript: null, requesterSummary: null, workdir: null };
  return {
    requesterReport: requester.report ?? NONE,
    requesterName: requester.name,
    requesterTitle: shownTitle(requester),
    requesterTranscript: requester.transcriptPath,
    requesterSummary: requester.summaryPath ?? (requester.cli === null ? SUMMARY_NOT_FOUND : summaryNotFoundYet(requester.cli, requester.index)),
    workdir: requester.cwd,
  };
}
