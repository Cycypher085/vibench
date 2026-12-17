/**
 * The updatedAt of a record that changes now. Always later than the previous one, even within
 * the same millisecond, so that two different copies of a record never carry the same time.
 */
export function nextUpdatedAt(previous: string, timestamp: string): string {
  if (timestamp > previous) return timestamp;
  return new Date(Date.parse(previous) + 1).toISOString();
}
