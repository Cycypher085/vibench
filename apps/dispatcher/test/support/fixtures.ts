// Example messages from packages/protocol/fixtures, used as scripts by the fakes. The calls of the device's own
// runner (session.start and the like) and the events a driver makes are not the protocol's any more: they are
// looked up in packages/sessions/fixtures when the protocol has no such file.
import { readFileSync } from 'node:fs';

export function fixture(name: string, group: 'valid' | 'invalid' = 'valid'): any {
  const path = fixturePath('@vibench/protocol', name, group) ?? fixturePath('@vibench/sessions', name, group);
  if (!path) throw new Error(`no fixture ${group}/${name}.json in the protocol or the sessions package`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

function fixturePath(pkg: string, name: string, group: string): string | undefined {
  try {
    return Bun.resolveSync(`${pkg}/fixtures/${group}/${name}.json`, import.meta.dir);
  } catch {
    return undefined;
  }
}
