import { GOAL_SCOPE } from './template.ts';

/**
 * The built-in session template (返工, session-templates.ts): the draft of the first message of a
 * session that reworks what the session before it did. Rendered for the issue when the user picks it
 * in the new-session form, then edited there; what is sent is what the user leaves in the box, so it
 * counts as the user's own. The form puts the Goal paragraph after it, which says what to change; a
 * Goal that does not name the problems (or none, its tag deleted) leaves them to the agent, from the
 * latest verification and the Reporter's conclusion. {{reworkNumber}} says which rework this is: the
 * issue's sessions made from this template, this one included (counted as their names are numbered,
 * apps/server domain/session-names.ts); the rule for the third rework on is always in the text, for
 * the agent to apply by that number. Lines are not wrapped, as for the merge prompt.
 */
export const REWORK_PROMPT_DEFAULT = [
  'The work so far on Vibench issue {{issueId}} ({{issueTitle}}) has not met the requirements. In this session, find out why and fix it. This is rework #{{reworkNumber}} of the issue.',
  GOAL_SCOPE,
  '',
  '1. Read the transcript of the session before this one, {{mainSessionName}} ({{mainSessionTitle}}): {{mainTranscript}}',
  '   Latest plan, if the issue has one: {{planVersion}}. Read it with `vibench plan show` using the full command path in your system instructions.',
  '2. Read the goal at the end of this message, and the report of the latest verification below, if there is one. Where the goal does not name the problems, work them out yourself from the latest verification (`vibench submission verification`: its verdict, conclusion, items left for the user to confirm, report and evidence) and the Reporter\'s conclusion on {{mainSessionName}} (`vibench session <n>`).',
  '   Reproduce each problem and find its cause before you change anything; where a test can show the problem, write that failing test first.',
  '   From the third rework on, first write down what each earlier rework changed and why the problem was still there (the earlier sessions are listed in your system instructions). Go on only if you find a cause they missed. Otherwise do not try another fix: report what blocks the work and what the user needs to decide.',
  '3. Fix them in `{{workdir}}`.',
  '4. Check the whole result against the issue description and plan, including these additional acceptance requirements:',
  '{{extraRequirements}}',
  '5. Finish with a report: how you reproduced each problem, its cause, what you changed, and how you checked it.',
  '',
  'The report of the latest verification, if there is one:',
  '{{lastVerificationReport}}',
].join('\n');

/** The name a session made from the rework template gets unless the user changes it. */
export const REWORK_SESSION_NAME = 'rework';
