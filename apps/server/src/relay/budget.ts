import { TUNNEL_LIMITS } from '@vibench/connection/tunnel';

/**
 * One device channel's queue budget: request credit reservations and records queued or in flight
 * on the socket. 64 KiB are kept for control frames.
 */
export class TunnelBudget {
  private used = 0;
  private closed = false;
  peak = 0;
  get bytes(): number { return this.used; }
  /** Bytes a non-control (or control) reservation may still take. */
  room(control = false): number {
    return this.closed ? 0 : this.limit(control) - this.used;
  }
  reserve(bytes: number, control = false): void {
    if (this.closed) throw Error('closed');
    if (!Number.isSafeInteger(bytes) || bytes < 0 || this.used + bytes > this.limit(control)) throw Error('queue_limit');
    this.used += bytes;
    this.peak = Math.max(this.peak, this.used);
  }
  close(): void { this.closed = true; this.used = 0; }
  release(bytes: number): void {
    if (this.closed) return;
    this.used -= bytes;
    if (this.used < 0) throw Error('budget_underflow');
  }
  private limit(control: boolean): number {
    return TUNNEL_LIMITS.queue - (control ? 0 : TUNNEL_LIMITS.controlReserve);
  }
}
