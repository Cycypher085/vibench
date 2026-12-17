import { run } from './inspect.ts';
import type { AgyProcessOptions } from './process.ts';

/** One gate per driver. A failed command consumes its slot too. */
export class Usage {
  private next = -Infinity;
  private busy = false;
  constructor(private readonly now = () => performance.now()) {}
  async read<T>(query: () => Promise<T>): Promise<T | undefined> {
    const now = this.now();
    if (this.busy || now < this.next) return;
    this.next = now + 300000;
    this.busy = true;
    try {
      return await query();
    } finally {
      this.busy = false;
    }
  }
}
export async function usageBuckets(path: string, options: AgyProcessOptions, env?: Record<string, string>) {
  const { stdout, code } = await run(path, ['usage', '--json'], options, AbortSignal.timeout(30000), env);
  if (code !== 0) throw Error('agy usage failed');
  const groups = JSON.parse(stdout)?.command?.data?.groups;
  if (!Array.isArray(groups)) throw Error('Invalid agy usage groups');
  return groups
    .flatMap((g) => (Array.isArray(g?.buckets) ? g.buckets : []))
    .filter((b) => b?.id === 'gemini-5h' || b?.id === 'gemini-weekly');
}
