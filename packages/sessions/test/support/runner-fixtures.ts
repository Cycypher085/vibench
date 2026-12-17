import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The example calls and events of the device's drivers (packages/sessions/fixtures/, which are also the scripts
// the fakes of the Dispatcher's and the Server's tests play). They were packages/protocol's examples until B10.

const DIR = join(import.meta.dirname, '..', '..', 'fixtures');

export type FixtureGroup = 'valid' | 'invalid';

export interface RunnerFixture {
  name: string;
  message: any;
}

export function runnerFixtures(group: FixtureGroup): RunnerFixture[] {
  return readdirSync(join(DIR, group))
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({
      name: file,
      message: JSON.parse(readFileSync(join(DIR, group, file), 'utf8')),
    }));
}

/** A fresh copy of one example, by its name without `.json`. */
export function runnerFixture(name: string, group: FixtureGroup = 'valid'): any {
  const found = runnerFixtures(group).find((item) => item.name === `${name}.json`);
  if (!found) throw new Error(`no such fixture: ${group}/${name}`);
  return structuredClone(found.message);
}
