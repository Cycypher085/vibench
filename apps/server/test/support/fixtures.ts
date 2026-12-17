import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const FIXTURES_DIR = dirname(require.resolve('@vibench/protocol/fixtures/valid/hello.json'));
// What the device's own runner and its drivers say (event.session.*, result.session.*) is the sessions package's.
const SESSIONS_FIXTURES_DIR = dirname(require.resolve('@vibench/sessions/fixtures/valid/event.session.started.json'));

function pathOf(name: string): string | undefined {
  return [FIXTURES_DIR, SESSIONS_FIXTURES_DIR].map((dir) => join(dir, `${name}.json`)).find((path) => existsSync(path));
}

/** Reads one of the example messages of the protocol package (or, when it has none, of the sessions package), e.g. `event.session.started`. */
export function loadFixture<T = Record<string, unknown>>(name: string): T {
  const path = pathOf(name);
  if (!path) throw new Error(`no example message named ${name}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

export function hasFixture(name: string): boolean {
  return pathOf(name) !== undefined;
}
