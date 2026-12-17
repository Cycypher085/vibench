import { isIPv6 } from 'node:net';
/**
 * The address that per-address limits count: an IPv6 client by its /64 (one subscriber's usual allocation, so one
 * machine cannot pose as millions of addresses), an IPv4-mapped address as the IPv4 address, anything else as given.
 */
export function addressKey(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const bare = ip.split('%')[0]!.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(bare); if (mapped) return mapped[1]!;
  const [head, tail] = bare.split('::') as [string, string | undefined];
  const groups = (part?: string) => part ? part.split(':').flatMap(g => g.includes('.') ? ['0', '0'] : [g]) : [];
  const left = groups(head); const right = groups(tail);
  const all = tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  return `${all.slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':')}::/64`;
}
export class Bucket {
  readonly rate: number;
  readonly burst: number;
  private tokens: number;
  private updated: number;
  constructor(rate: number, burst: number, now: number) { this.rate = rate; this.burst = burst; this.tokens = burst; this.updated = now; }
  take(now: number, amount = 1) {
    this.refill(now);
    if (amount > this.tokens) return false;
    this.tokens -= amount; return true;
  }
  /** Debits even into debt, for data that already arrived; false while in debt. charge(now, 0) asks whether it is repaid. */
  charge(now: number, amount: number) { this.refill(now); this.tokens -= amount; return this.tokens >= 0; }
  private refill(now: number) {
    this.tokens = Math.min(this.burst, this.tokens + Math.max(0, now - this.updated) * this.rate / 1000); this.updated = now;
  }
}
/** Bounded key storage; exhaustion rejects newcomers, never evicts an existing limiter. */
export class Rates {
  private entries = new Map<string, { bucket: Bucket; expires: number }>();
  readonly capacity: number;
  constructor(capacity: number) { this.capacity = capacity; }
  take(key: string, now: number, perSecond: number, burst: number) {
    let entry = this.entries.get(key);
    if (!entry) {
      this.sweep(now);
      if (this.entries.size >= this.capacity) return false;
      entry = { bucket: new Bucket(perSecond, burst, now), expires: now }; this.entries.set(key, entry);
    }
    entry.expires = now + Math.max(60000, burst / perSecond * 1000);
    return entry.bucket.take(now);
  }
  /** True when key has no limiter yet and the table has no room for a new one. */
  full(key: string, now: number) { if (this.entries.has(key)) return false; this.sweep(now); return this.entries.size >= this.capacity; }
  sweep(now: number) { for (const [key, entry] of this.entries) if (entry.expires <= now) this.entries.delete(key); }
  get size() { return this.entries.size; }
}
