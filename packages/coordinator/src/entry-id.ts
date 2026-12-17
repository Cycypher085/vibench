/** Canonical Thread references. Keep the pattern in the MCP schema as well as checking the numeric bound. */
export const ENTRY_ID = /^E:[1-9]\d*$/;

export function entryId(seq: number): string {
  if (!Number.isSafeInteger(seq) || seq < 1) throw new RangeError('Invalid entry sequence');
  return 'E:' + seq;
}

export function entrySeq(id: string): number | undefined {
  if (!ENTRY_ID.test(id)) return undefined;
  const seq = Number(id.slice(2));
  return Number.isSafeInteger(seq) ? seq : undefined;
}

export const isEntryId = (id: string) => entrySeq(id) !== undefined;
