import type { VersionPair } from './versions.ts';

export interface VersionRecord {
  schema: 1;
  hostId: string;
  page: VersionPair;
  host: VersionPair;
  at: number;
}

function valid(pair: VersionPair): boolean {
  return (
    Number.isSafeInteger(pair?.apiVersion) &&
    pair.apiVersion > 0 &&
    Number.isSafeInteger(pair.tunnelVersion) &&
    pair.tunnelVersion > 0
  );
}

export function versionRecord(value: unknown): VersionRecord | undefined {
  const record = value as VersionRecord;
  if (
    record?.schema === 1 &&
    typeof record.hostId === 'string' &&
    /^rh_[A-Za-z0-9_-]{43}$/.test(record.hostId) &&
    valid(record.page) &&
    valid(record.host) &&
    Number.isSafeInteger(record.at) &&
    record.at >= 0
  )
    return record;
  return undefined;
}

const same = (a: VersionPair, b: VersionPair) => a.apiVersion === b.apiVersion && a.tunnelVersion === b.tunnelVersion;

export function holdsBack(record: VersionRecord | undefined, mine: VersionPair, now: number): boolean {
  if (!record || now < record.at || now - record.at >= 14 * 86400000) return false;
  return same(record.page, record.host) && !same(record.page, mine);
}
