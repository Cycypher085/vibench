// How the hosted page reaches its host (kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md
// 「第一次的选择」「连接页里的切换」): through the relay, or straight over the user's tailnet to the
// address the host gives (`direct`). The choice is kept per pairing in its own IndexedDB record
// (store.ts, key `path`), apart from the pairing and its login.
//
// - Not decided yet: the relay, and one probe of the host's address, when it gives one of a shape
//   the build allows. The probe's result is the decision (`auto`), once per pairing: a second
//   result, another tab's included, changes nothing.
// - The user's choice (`user`) is never changed by anything automatic.
// - Set to direct, the page never falls back to the relay; with no usable address it does not
//   connect at all, and says so (direct_unreachable).
// - An address is used only if it is of a shape the build allows (VIBENCH_DIRECT_ORIGINS, the same
//   patterns as the CSP's connect-src): what the host says is not enough, as with the relay.
//
// Pure functions: connection.ts keeps the record in memory and writes what these return.

export type PathChoice = 'relay' | 'direct';

export interface PathRecord {
  schema: 1;
  /** The pairing it is for: a record of another one is no record. */
  generation: number;
  choice: PathChoice;
  /** `auto`: the probe's result; `user`: chosen on the connection page (or 改用中转). */
  decided: 'auto' | 'user';
  /** The last address the host gave, of an allowed shape; null when it gave none. */
  directUrl: string | null;
}

export type PathDecision =
  | { open: 'relay'; probe?: string }
  /** `url` null: set to direct with no usable address, nothing is opened. */
  | { open: 'direct'; url: string | null };

/** The host's mount path: /vibench/ and the first 8 characters of its ID (base64url). */
const MOUNT = /^\/vibench\/[A-Za-z0-9_-]{8}$/;

/**
 * The address is of a shape one of the build's patterns allows: `wss://*.<suffix>` a host ending in
 * `.<suffix>` (not the suffix itself) without a port, `wss://<host>` that host without a port,
 * `ws://<host>:*` that host with any port; the path the host's mount, nothing else.
 */
export function allowedDirect(url: string, patterns: readonly string[]): boolean {
  if (/[?#@\s]/.test(url)) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || !MOUNT.test(parsed.pathname)) return false;
  return patterns.some((pattern) => matches(parsed, pattern));
}

function matches(url: URL, pattern: string): boolean {
  const found = /^(wss?):\/\/(\*\.)?([^/:]+)(:\*)?$/.exec(pattern);
  if (!found) return false;
  const [, scheme, wildcard, host, anyPort] = found;
  if (url.protocol !== `${scheme}:`) return false;
  if (anyPort) return !wildcard && url.hostname === host;
  if (url.port !== '') return false;
  return wildcard ? url.hostname.endsWith(`.${host}`) && url.hostname.length > host!.length + 1 : url.hostname === host;
}

/** The record as stored is one this page writes, for the pairing of now; anything else is none. */
export function currentPath(value: unknown, generation: number): PathRecord | undefined {
  const record = value as PathRecord;
  const ok =
    typeof value === 'object' &&
    value !== null &&
    record.schema === 1 &&
    record.generation === generation &&
    (record.choice === 'relay' || record.choice === 'direct') &&
    (record.decided === 'auto' || record.decided === 'user') &&
    (record.directUrl === null || typeof record.directUrl === 'string');
  return ok ? record : undefined;
}

/** Which way to open the tunnel now, and whether to probe the host's address on the side. */
export function pathDecision({
  record,
  offer,
  allowed,
  generation,
}: {
  record: PathRecord | undefined;
  /** The address the host gave on this page, if any. */
  offer: string | null;
  allowed: readonly string[];
  generation: number;
}): PathDecision {
  const current = currentPath(record, generation);
  if (current?.choice === 'direct') {
    const url = current.directUrl;
    return { open: 'direct', url: url !== null && allowedDirect(url, allowed) ? url : null };
  }
  if (current) return { open: 'relay' };
  return offer !== null && allowedDirect(offer, allowed) ? { open: 'relay', probe: offer } : { open: 'relay' };
}

/** The probe's result: the decision, if nothing was decided for this pairing yet; undefined: nothing to write. */
export function afterProbe(
  record: PathRecord | undefined,
  generation: number,
  url: string,
  ok: boolean,
): PathRecord | undefined {
  if (currentPath(record, generation)) return undefined;
  return { schema: 1, generation, choice: ok ? 'direct' : 'relay', decided: 'auto', directUrl: url };
}

/** The user chose: kept as theirs, with the address the host gave (or the one known before). */
export function afterChoice(
  record: PathRecord | undefined,
  generation: number,
  choice: PathChoice,
  offer: string | null,
  allowed: readonly string[],
): PathRecord {
  const known = currentPath(record, generation)?.directUrl ?? null;
  const url = offer !== null && allowedDirect(offer, allowed) ? offer : known;
  return { schema: 1, generation, choice, decided: 'user', directUrl: url };
}

/**
 * The host said its address (or that it has none): the record follows it, keeping its choice. No
 * record, nothing is written (a Mac without direct leaves the page undecided); undefined: no change.
 */
export function withOffer(
  record: PathRecord | undefined,
  generation: number,
  offer: string | null,
  allowed: readonly string[],
): PathRecord | undefined {
  const current = currentPath(record, generation);
  if (!current) return undefined;
  const url = offer !== null && allowedDirect(offer, allowed) ? offer : null;
  return url === current.directUrl ? undefined : { ...current, directUrl: url };
}

/**
 * Whether the store may write `next` over what it holds for the pairing: an automatic result only
 * where nothing was decided, or to change the address of the same automatic result; the user's
 * choice always. So two tabs probing at once decide once, and nothing automatic follows the user.
 */
export function pathWriteAllowed(existing: PathRecord | undefined, next: PathRecord): boolean {
  if (next.decided === 'user') return true;
  if (!existing) return true;
  return existing.decided === 'auto' && existing.choice === next.choice;
}
