import type { VerificationVerdict } from '../db/schema.ts';

type MergeObservation = { integrated: boolean | null; dirty: number | null; checkedAt: string };

/** Verification failures take precedence; only fresh git facts authorize completion. */
export function mergeOutcome(verdict: VerificationVerdict | null, observation: MergeObservation | null, since: string): { attention: 'merge_verification_failed' | 'merge_incomplete' | 'merge_needs_user' } | { end: 'done' } {
  if (verdict === 'fail') return { attention: 'merge_verification_failed' } as const;
  if (!observation || observation.checkedAt < since || observation.integrated !== true || (observation.dirty ?? 0) !== 0)
    return { attention: 'merge_incomplete' } as const;
  if (verdict === 'needs_user') return { attention: 'merge_needs_user' } as const;
  return { end: 'done' } as const;
}
