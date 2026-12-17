import type { PromptValues } from '../render.ts';
import { shownTitle } from './session-note.ts';

// What the prompts are filled in with, as the server reads it from its data (取值, apps/server
// domain/prompt-inputs.ts there): raw values, null where there is none. What a prompt says in place of
// a missing value (None., empty) is the package's, in the modules that fill each prompt in.

/** The issue as the prompts show it. number is null only in a preview of an issue not saved yet. */
export interface IssueFacts {
  id: string;
  number: number | null;
  title: string;
  /** As written; the first message of an initial session puts the attachments' paths in it. */
  description: string;
  extraRequirements: string | null;
}

/**
 * A session as another session's prompt points at it: its name, its title (its Goal, else the first
 * line of its first message, prompt, without one; shownTitle), its transcript and its working directory.
 */
export interface SessionFacts {
  name: string;
  title: string | null;
  /** What the user said the session is for; absent or null for sessions without one. */
  goal?: string | null;
  prompt: string;
  transcriptPath: string | null;
  cwd: string;
}

/**
 * What a session template, and the planning and design prompts, are filled in with
 * (TEMPLATE_VARIABLES): the issue, its latest plan version, the main session a new session takes over
 * from, the project directory and the report of the issue's latest verification (its conclusion when
 * the report is not there). null renders as nothing.
 */
export interface TemplateFacts {
  issue: IssueFacts;
  planVersion: number | null;
  main: SessionFacts | null;
  projectPath: string | null;
  lastVerificationReport: string | null;
  /** Which rework a session made now from the rework template would be: the issue's rework sessions plus one. */
  reworkNumber: number;
}

/** {{issueNumber}}: nothing for an issue not saved yet. */
export function issueNumber(issue: Pick<IssueFacts, 'number'>): string | null {
  return issue.number === null ? null : String(issue.number);
}

/** The values of TEMPLATE_VARIABLES. */
export function templateValues(facts: TemplateFacts): PromptValues {
  const { issue, main } = facts;
  return {
    issueId: issue.id,
    issueNumber: issueNumber(issue),
    issueTitle: issue.title,
    issueDescription: issue.description,
    extraRequirements: issue.extraRequirements,
    planVersion: facts.planVersion === null ? null : `version ${facts.planVersion}`,
    mainSessionName: main?.name ?? null,
    mainSessionTitle: main ? shownTitle(main) : null,
    mainTranscript: main?.transcriptPath ?? null,
    workdir: main?.cwd ?? null,
    projectPath: facts.projectPath,
    lastVerificationReport: facts.lastVerificationReport,
    reworkNumber: String(facts.reworkNumber),
  };
}
