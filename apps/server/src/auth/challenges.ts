import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError } from '../errors.ts';

/** `verify` is a passkey login proving its user again; its binding is the login, not a browser cookie. */
type Purpose = 'login' | 'register' | 'verify';
interface Metadata { purpose: Purpose; linkId?: string }
export const CHALLENGE_TTL_MS = 300_000;
export const MAX_USED_CHALLENGES = 4096;

/** Issuing is stateless. Only successfully verified ceremonies occupy replay-cache slots. */
export class ChallengeStore {
  private readonly now: () => Date;
  private readonly secret = randomBytes(32);
  private readonly used = new Map<string, number>();

  constructor(now: () => Date) { this.now = now; }

  issue(metadata: Metadata, binding: string): string {
    const payload = [this.now().getTime() + CHALLENGE_TTL_MS, metadata.purpose, metadata.linkId ?? '', randomBytes(32).toString('base64url')].join('.');
    return Buffer.from(`${payload}.${this.signature(payload, binding).toString('base64url')}`).toString('base64url');
  }

  check(challenge: string, purpose: Purpose, binding: string): { linkId?: string; expiresAt: number } | undefined {
    if (!binding || challenge.length > 512 || !/^[\w-]+$/.test(challenge)) return undefined;
    const decoded = Buffer.from(challenge, 'base64url');
    if (decoded.toString('base64url') !== challenge) return undefined;
    const parts = decoded.toString().split('.');
    if (parts.length !== 5) return undefined;
    const [expiry, kind, linkId, nonce, signature] = parts;
    if (kind !== purpose || !/^[\w-]{43}$/.test(nonce!) || !/^[\w-]{43}$/.test(signature!)) return undefined;
    const expiresAt = Number(expiry);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= this.now().getTime()) return undefined;
    const actual = Buffer.from(signature!);
    const expected = Buffer.from(this.signature(parts.slice(0, 4).join('.'), binding).toString('base64url'));
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return undefined;
    this.prune();
    if (this.used.has(digest(challenge))) return undefined;
    return { ...(linkId ? { linkId } : {}), expiresAt };
  }

  /** Call synchronously only AFTER signature/UV/origin/RP verification and business rechecks. */
  consume(challenge: string, purpose: Purpose, binding: string): boolean {
    const metadata = this.check(challenge, purpose, binding);
    if (!metadata) return false;
    // Never evict unexpired replay evidence. Anonymous/invalid requests cannot fill this cache.
    if (this.used.size >= MAX_USED_CHALLENGES) {
      throw new AppError(503, 'passkey_busy', '通行密钥登录暂时繁忙，请稍后再试');
    }
    this.used.set(digest(challenge), metadata.expiresAt);
    return true;
  }

  private signature(payload: string, binding: string): Buffer {
    return createHmac('sha256', this.secret).update(payload).update('\0').update(binding).digest();
  }

  private prune(): void {
    const now = this.now().getTime();
    for (const [key, expiry] of this.used) if (expiry <= now) this.used.delete(key);
  }
}

function digest(challenge: string): string { return createHash('sha256').update(challenge).digest('hex'); }
