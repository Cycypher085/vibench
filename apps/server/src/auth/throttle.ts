export interface ThrottleOptions {
  maxFailures: number;
  lockMs: number;
  now: () => Date;
}

/**
 * Limits consecutive failed logins. There is one user, so there is one counter for
 * everybody: the address of a client behind a tunnel cannot be trusted anyway.
 *
 * Once the limit is reached logins are locked for a while. After the lock every further
 * failure locks again at once, until a login succeeds.
 */
export class LoginThrottle {
  private readonly options: ThrottleOptions;
  private failures = 0;
  private lockedUntil = 0;

  constructor(options: ThrottleOptions) {
    this.options = options;
  }

  /** Milliseconds until logins are possible again, 0 if they are possible now. */
  lockedForMs(): number {
    return Math.max(0, this.lockedUntil - this.options.now().getTime());
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.options.maxFailures) {
      this.lockedUntil = this.options.now().getTime() + this.options.lockMs;
    }
  }

  recordSuccess(): void {
    this.failures = 0;
    this.lockedUntil = 0;
  }
}
