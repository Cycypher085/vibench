import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';

// The contract stays a set of types that stands alone: the server and the web both read it, so it
// must not pull in the server's database or business code, React, or anything that runs.

const PACKAGE = join(import.meta.dirname, '..');
const SRC = join(PACKAGE, 'src');
const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((name) => name.endsWith('.ts'))
  .map((name) => ({ name, text: readFileSync(join(SRC, name), 'utf8') }));

/**
 * @vibench/sessions builds on the contract (its items are the contract's), never the other way round:
 * the contract refers to it in no form, a type included, by name or by a relative path. The whole text
 * is read, comments too, so that a `/// <reference types>` counts; in prose, say "the sessions package".
 */
const SESSIONS = /@vibench\/sessions(?![\w-])|(?:\.\.\/)+(?:packages\/)?sessions\//;

describe('@vibench/http', () => {
  it.each(sources)('$name only refers to the package itself, and only to types', ({ text }) => {
    const imports = [...text.matchAll(/^(import|export)\b[^;]*?\bfrom\s+'([^']+)'/gms)];
    for (const [statement, , from] of imports) {
      expect(from).toMatch(/^\.\/[\w-]+\.ts$/);
      expect(statement).toMatch(/^(import type|export type)\b/);
    }
  });

  it.each(sources)('$name declares no values', ({ text }) => {
    expect(text).not.toMatch(/^export\s+(const|let|var|function|class|enum|default)\b/m);
  });

  it.each([...sources, { name: 'package.json', text: readFileSync(join(PACKAGE, 'package.json'), 'utf8') }])(
    '$name does not refer to @vibench/sessions',
    ({ text }) => {
      expect(text).not.toMatch(SESSIONS);
    },
  );
});

describe('the check for @vibench/sessions', () => {
  it.each([
    ['a type import in double quotes', 'import type { ItemData } from "@vibench/sessions";'],
    ['a type import in single quotes', "import type { ItemData } from '@vibench/sessions';"],
    ['an import type', "export type Payload = import('@vibench/sessions').ItemData;"],
    ['a subpath', "export type { ViewAdapter } from '@vibench/sessions/claude';"],
    ['a reference directive', '/// <reference types="@vibench/sessions" />'],
    ['a relative path into the package', "import type { ItemData } from '../../sessions/src/items.ts';"],
    ['a dependency', '"dependencies": { "@vibench/sessions": "workspace:*" }'],
  ])('finds %s', (_case, text) => {
    expect(text).toMatch(SESSIONS);
  });

  it('leaves the contract its own sessions.ts, routes and other packages', () => {
    for (const text of [
      "import type { SessionView } from './sessions.ts';",
      '/** GET /agent/v1/sessions/:index, the file the kb skill writes under kb/sessions/ */',
      "import type { X } from '@vibench/sessions-extra';",
    ])
      expect(text).not.toMatch(SESSIONS);
  });
});
