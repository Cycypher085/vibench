// Verification (验证): a session checks the issue's work against its acceptance criteria and reports a
// verdict with a report and evidence. What it submitted is a submission of kind verification
// (submissions.ts); the user still ends the issue, a verdict never does.

import type { Open } from './common.ts';

// kb/docs/glossary.md lists these values: a change goes there in the same commit.
export type VerificationVerdict = 'pass' | 'fail' | 'needs_user';

/** This session's latest verification that was not voided: number is its "第 N 次". */
export interface SessionVerification {
  number: number;
  verdict: Open<VerificationVerdict>;
  submittedAt: string;
}
