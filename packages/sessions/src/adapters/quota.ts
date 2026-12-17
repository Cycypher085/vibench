/** Native fields are untrusted; unknown values must never turn into zero usage. */
export function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
export function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
export function resetTime(value: unknown): string | null {
  const seconds = finite(value);
  if (seconds === null) return null;
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
export function percentage(value: unknown, scale = 1): number | null {
  const number = finite(value);
  if (number === null || number < 0 || number > 100 / scale) return null;
  return Math.round(number * scale * 1e8) / 1e8;
}
