/** Compare the exact serialized Origin sent by browsers. Omission preserves the server default. */
export function relayOrigins(values?: string[]): string[] | undefined {
  for (const value of values ?? []) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.origin !== value || url.hostname.includes('*'))
      throw new Error('invalid_origin');
  }
  return values;
}
