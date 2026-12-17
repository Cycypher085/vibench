import type { IssueChoices, IssueChoicesView } from '@vibench/http';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { issueChoices } from '../../db/schema.ts';

// 上次新建 Issue 的选择 (kb/docs/server-api.md「新建 Issue 的上次选择」): the initial session and the
// four follow-up rows the account's last new issue was saved with, one row per user. The issue form
// of a new issue starts from them; what the web does with a value it cannot run is the web's.

/** The fields remembered, as the issue stores them. */
const FIELDS = [
  'initialKind',
  'planMode',
  'designSkills',
  'agent',
  'provider',
  'model',
  'effort',
  'executeAgent',
  'executeProvider',
  'executeModel',
  'executeEffort',
  'autoReview',
  'reviewAgent',
  'reviewProvider',
  'reviewModel',
  'reviewEffort',
  'verificationMode',
  'verificationAgent',
  'verificationProvider',
  'verificationModel',
  'verificationEffort',
  'mergeAgent',
  'mergeProvider',
  'mergeModel',
  'mergeEffort',
] as const satisfies readonly (keyof IssueChoices)[];

/** The choices an issue was saved with. */
function choicesOf(issue: IssueChoices): IssueChoices {
  return Object.fromEntries(FIELDS.map((field) => [field, issue[field]])) as IssueChoices;
}

/** Whether saving a draft changed any of its choices: a draft saved with the same ones is no new choice. */
export function choicesChanged(before: IssueChoices, after: IssueChoices): boolean {
  return FIELDS.some((field) => before[field] !== after[field]);
}

/** Records `issue`'s choices as userId's last, in place of the ones before. */
export function rememberChoices(tx: Tx, userId: string, issue: IssueChoices, at: string): void {
  const values = { choices: choicesOf(issue), updatedAt: at };
  tx.insert(issueChoices)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: issueChoices.userId, set: values })
    .run();
}

/** userId's last choices; none before the first issue is saved. */
export function readChoices(tx: Tx, userId: string): IssueChoicesView {
  const row = tx.select().from(issueChoices).where(eq(issueChoices.userId, userId)).get();
  if (!row) return { choices: null, updatedAt: null };
  const { choices } = row;
  return {
    choices: {
      ...choices,
      provider: choices.agent === 'claude' ? (choices.provider ?? 'subscription') : null,
      executeProvider: choices.executeProvider ?? null,
      reviewProvider: choices.reviewProvider ?? null,
      verificationProvider: choices.verificationProvider ?? null,
      mergeProvider: choices.mergeProvider ?? null,
    },
    updatedAt: row.updatedAt,
  };
}
