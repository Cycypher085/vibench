import type { ErrorCode } from '@vibench/protocol';

/** A command failed in a way the server should see. Becomes a failed result with this code. */
export class CommandError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'CommandError';
  }
}
