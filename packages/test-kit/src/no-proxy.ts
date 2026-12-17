const LOOPBACK = ['127.0.0.1', 'localhost'];

/** A NO_PROXY value that also bypasses the proxy for the loopback hosts; what was there stays, nothing is doubled. */
export function withLoopback(value: string | undefined): string {
  const entries = (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return [...entries, ...LOOPBACK.filter((host) => !entries.includes(host))].join(',');
}
