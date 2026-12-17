/**
 * What the report usage says after the command, for the session reported on (prompts.ts reportHint):
 * plan, whether it may submit a plan (report-decision.ts canSubmitPlan); purpose, what its purpose
 * adds before the plan rule (reportNotes).
 */
export interface ReportHint { purpose: 'planning' | 'design' | null; plan: boolean; planRoots?: string[] }

/** A design session's pages are its artifacts, fragments without <html> included; only the pages, not a plan. */
export const DESIGN_FILES = 'This is a design session. Submit the design files this turn wrote or updated with --artifact, in the order the reply lists them. They are the deliverable, including HTML pages that have no <html> or <head>. Development is none.';
/** Which file a planning session's plan is. */
export const PLANNING_PLAN_FILE = 'This is a planning session: its plan is the file the first message asked for.';
/** When a turn submits a plan: one rule for every session that may submit one, whatever its purpose. */
export const PLAN_RULE = 'Submit a plan with --plan <path> only when this turn wrote or revised a Markdown plan for this issue and ended with it ready for the user to review, without changing project code or configuration; development is then none. Discussion, questions or an unfinished plan: no --plan. A plan file goes only with --plan, never with --artifact.';

/**
 * The notes after the report command (kb/docs/agent-messages.md): what the
 * session's purpose adds, then the plan rule when it may submit a plan; null when there is nothing.
 */
function reportNotes(hint: ReportHint): string | null {
  const notes = [
    ...(hint.purpose === 'design' ? [DESIGN_FILES] : []),
    ...(hint.purpose === 'planning' && hint.plan ? [PLANNING_PLAN_FILE] : []),
    ...(hint.plan ? [PLAN_RULE] : []),
    ...(hint.plan && hint.planRoots?.length ? [`The plan file may also be in ${hint.planRoots.join(' or ')}; nowhere else outside the working directory.`] : []),
  ];
  return notes.length ? notes.join(' ') : null;
}

/** Complete report command, only in the Reporter's own prompt. */
export function reportUsage(cli: string, kind: string, hint: ReportHint = { purpose: null, plan: false }): string {
  const notes = reportNotes(hint);
  return `${cli} report${['start', 'execute', 'manual'].includes(kind) ? ' --development done|unfinished|none' : ''} --verification done|none --conclusion <text> [--verdict pass|fail|needs_user] [--confirm <item>]... [--summary <path>] [--report <path>]${kind === 'review' ? ' [--review-report <path>]' : ''}${hint.plan ? ' [--plan <path>]' : ''} [--evidence <path>]... [--artifact <path>]... [--name <path>=<name>]... [--title <title>] [--session-title <title>]` + (notes ? `\n\n${notes}` : '') + `\n\nOnly if you need a read command not named above, run \`${cli} skill\` for usage or \`${cli} --help\` for every command and option.`;
}
