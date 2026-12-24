import type { IssueCore, IssueRef } from '@vibench/http';

/** The most of a description a reference carries, in UTF-16 code units: its preview shows three lines. */
export const ISSUE_SUMMARY_MAX = 200;

const characters = new Intl.Segmenter();

/** The start of a description, at most ISSUE_SUMMARY_MAX long, cut between two characters as they are read. */
export function issueSummary(description: string): string {
  if (description.length <= ISSUE_SUMMARY_MAX) return description;
  return description.slice(0, characters.segment(description).containing(ISSUE_SUMMARY_MAX)!.index);
}

/**
 * What a reference to the Issue shows. The Server answers the project's list with it, and the Web makes
 * the same of the Issue a push brings.
 */
export function issueRef(
  issue: Pick<IssueCore, 'id' | 'number' | 'title' | 'description' | 'state' | 'updatedAt'>,
): IssueRef {
  const { id, number, title, description, state, updatedAt } = issue;
  return { id, number, title, summary: issueSummary(description), state, updatedAt };
}
