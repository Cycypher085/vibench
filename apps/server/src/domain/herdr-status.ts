import type { Device } from '@vibench/http';
import type { HerdrStatus } from '@vibench/protocol';

/** Connection facts persist; the pane directory does not. */
export type StoredHerdrStatus = HerdrStatus & { reportedAt: string };

export function herdrStatusView(status: StoredHerdrStatus | null): Device['herdr'] {
  return status
    ? {
        state: status.state,
        reason: status.reason ?? null,
        serverVersion: status.serverVersion ?? null,
        serverStale: newerBinary(status.serverVersion, status.binaryVersion),
      }
    : null;
}

// Strict semver precedence, including prereleases. Build metadata never changes precedence.
// Compare numeric identifiers as strings so arbitrarily large version components remain exact.
const numeric = '(0|[1-9][0-9]*)';
const semver = new RegExp(
  `^${numeric}\\.${numeric}\\.${numeric}(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`,
);
function version(value: string | undefined): string[] | undefined {
  const match = value === undefined ? null : semver.exec(value);
  if (!match) return undefined;
  const pre = match[4]?.split('.') ?? [];
  if (pre.some((part) => /^[0-9]+$/.test(part) && part.length > 1 && part.startsWith('0'))) return undefined;
  return [match[1]!, match[2]!, match[3]!, ...pre];
}
function compareNumber(a: string, b: string): number {
  return a.length - b.length || (a > b ? 1 : a < b ? -1 : 0);
}
function newerBinary(server: string | undefined, binary: string | undefined): boolean {
  const a = version(binary),
    b = version(server);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    const compared = compareNumber(a[i]!, b[i]!);
    if (compared) return compared > 0;
  }
  if (a.length === 3 || b.length === 3) return a.length === 3 && b.length > 3;
  for (let i = 3; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined || b[i] === undefined) return a[i] !== undefined;
    if (a[i] === b[i]) continue;
    const an = /^[0-9]+$/.test(a[i]!),
      bn = /^[0-9]+$/.test(b[i]!);
    if (an && bn) return compareNumber(a[i]!, b[i]!) > 0;
    if (an !== bn) return !an;
    return a[i]! > b[i]!;
  }
  return false;
}
