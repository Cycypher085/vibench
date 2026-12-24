// Which start of the device this is, for hello. The id is the system's own: a new one at every start, the same over
// a sleep, a change of the clock and a new dispatcher. The time follows the clock, so only the ids are compared.
import type { Hello } from '@vibench/protocol';
import { output } from './monitor.ts';

export type Boot = NonNullable<Hello['dispatcher']['boot']>;

/** What sysctl printed: the id, then the time as `{ sec = …, usec = … } …`. */
export function parseBoot(text: string): Boot | undefined {
  const [id = '', time = ''] = text.split('\n');
  const started = /^\{ sec = (\d+), usec = (\d+) \}/.exec(time);
  if (!/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/i.test(id) || !started) return undefined;
  return { id, at: new Date(Number(started[1]) * 1000 + Math.floor(Number(started[2]) / 1000)).toISOString() };
}

/** undefined when the system does not say (not macOS). */
export async function readBoot(): Promise<Boot | undefined> {
  if (process.platform !== 'darwin') return undefined;
  const text = await output(['/usr/sbin/sysctl', '-n', 'kern.bootsessionuuid', 'kern.boottime']);
  return text === undefined ? undefined : parseBoot(text);
}
