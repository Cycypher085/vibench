// {{requesterSummary}} of the verification and Code Review prompts while the session's summary file is
// not found yet; once it is, the value is its path.

/** Not found yet, and the session cannot read it with the command line. */
export const SUMMARY_NOT_FOUND = 'not found yet.';

/** Not found yet, and the command that shows it once found: the session with this number. */
export function summaryNotFoundYet(cli: string, index: number): string {
  return `${SUMMARY_NOT_FOUND} \`${cli} session ${index}\` shows it once found.`;
}
