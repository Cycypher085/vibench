import { ApiError, OutcomeUnknownError } from './api/client.ts';
import { passkeyFailure } from './passkey.ts';

// Sensitive operations of a passkey login on the hosted page (kb/docs/server-api.md「敏感操作与补验」,
// security review B-O1): making a pairing link, deleting a passkey, a Dispatcher pairing code,
// granting a sub-device SSH access, and a new push subscription. Five minutes after the login last
// proved its user, the host answers 403 passkey_verification_required and does nothing. The page asks the
// user to verify once with the passkey (Face ID on an iPhone) and sends the operation again; a
// background resubmission (the push reconcile) never asks. The password login of the Mac's own
// entrance is never asked.

/** The host wants a fresh user verification before this operation; it did nothing. */
export function needsPasskeyVerification(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.code === 'passkey_verification_required';
}

/** The user closed the confirmation without verifying: the operation was not done. */
export class PasskeyVerificationDeclined extends Error {
  constructor() {
    super('通行密钥验证没有完成');
    this.name = 'PasskeyVerificationDeclined';
  }
}

/**
 * Runs a sensitive operation; when the host wants a verification first, `confirm` asks the user (it
 * resolves true once verified, false when they gave up) and the operation goes out again. Each send
 * after the first follows a confirmation of its own, so a verification that ran out again (the
 * confirmation left open past five minutes) asks again instead of looping.
 */
export async function withPasskeyVerification<T>(operation: () => Promise<T>, confirm: () => Promise<boolean>): Promise<T> {
  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (!needsPasskeyVerification(error)) throw error;
      if (!(await confirm())) throw new PasskeyVerificationDeclined();
    }
  }
}

/**
 * Why a verification did not go through, as the confirmation shows it: the user pressed 取消 in the
 * system's sheet (nothing to say, press again); the host refused it (passkey_failed: options run out
 * or used, no UV) or its answer was lost, both needing new options; no passkeys in this browser; or
 * anything else, shown as it came.
 */
export type VerifyProblem =
  | { kind: 'cancelled' }
  | { kind: 'refused'; newOptions: true }
  | { kind: 'lost'; newOptions: true }
  | { kind: 'unsupported' }
  | { kind: 'fault'; error: unknown };

export function verifyProblem(error: unknown): VerifyProblem {
  if (error instanceof OutcomeUnknownError) return { kind: 'lost', newOptions: true };
  if (error instanceof ApiError) {
    return error.code === 'passkey_failed' ? { kind: 'refused', newOptions: true } : { kind: 'fault', error };
  }
  const failure = passkeyFailure(error);
  if (failure === 'cancelled') return { kind: 'cancelled' };
  if (failure === 'unsupported') return { kind: 'unsupported' };
  return { kind: 'fault', error };
}
