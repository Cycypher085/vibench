/** Runs in the browser before the app starts. Only affects usage statistics. */
export function markAgentCheck({ origin, key }: { origin: string; key: string }) {
  if (location.origin === origin) localStorage.setItem(key, '1');
}
