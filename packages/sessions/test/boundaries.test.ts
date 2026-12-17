import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';

// The package must run and be tested without the server (kb/plans/coordinator/index.md「包和 host 之间」):
// the server's old session module uses it now, the sessions package and the coordinator later. Its
// sources import only each other, the contracts (@vibench/protocol, @vibench/http) and drizzle-orm.
// Nothing of apps/; not @vibench/prompts, the words sent to an agent are the host's (K15). Of drizzle-orm
// only what defines tables and types and builds queries: a driver's entry (drizzle-orm/node-sqlite and
// the like) opens a connection, and the connection is the host's to give; no other database either.
// Only static imports, so that nothing gets past this check.

const SRC = join(import.meta.dirname, '..', 'src');
const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((name) => name.endsWith('.ts'))
  .map((name) => ({ name: relative(SRC, join(SRC, name)), text: readFileSync(join(SRC, name), 'utf8') }));
/** The contracts the package may import, and their subpaths. */
const CONTRACTS = ['@vibench/protocol', '@vibench/http'];
/** The one library besides drizzle-orm: the schemas of the device's own calls and events (runner-commands.ts, runner-events.ts). */
const LIBRARIES = ['zod'];
/** The entries of drizzle-orm it may import, these and no other: tables, types and queries, no driver. */
const DRIZZLE = ['drizzle-orm', 'drizzle-orm/sqlite-core'];
const allowed = (from: string) =>
  DRIZZLE.includes(from) ||
  LIBRARIES.includes(from) ||
  CONTRACTS.some((name) => from === name || from.startsWith(`${name}/`));
/** Before a `/` that starts a regular expression rather than divides. */
const REGEX_AFTER =
  /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await))$/;

interface Masked {
  /** The source with comments, the text of strings and templates and regular expressions blanked, same length and lines. */
  code: string;
  /** Each quoted string: where its text starts and ends. */
  strings: Map<number, number>;
}

/**
 * Blanks everything that is not code, so a word in a comment, a string or a pattern is not read as
 * code. The same as packages/prompts/test/boundaries.test.ts.
 */
function mask(text: string): Masked {
  const out = text.split('');
  const strings = new Map<number, number>();
  const blank = (from: number, to: number) => {
    for (let at = from; at < to; at++) if (out[at] !== '\n') out[at] = ' ';
  };
  /** For each template expression `${…}` still open, the brace depth it opened at. */
  const open: number[] = [];
  let depth = 0;
  // Reads template text from `from` up to the closing backtick or the next `${`; returns where code resumes.
  const template = (from: number): number => {
    for (let at = from; at < text.length; at++) {
      if (text[at] === '\\') {
        at++;
      } else if (text[at] === '`') {
        blank(from, at);
        return at + 1;
      } else if (text[at] === '$' && text[at + 1] === '{') {
        blank(from, at);
        open.push(depth++);
        return at + 2;
      }
    }
    throw new Error(`a template that does not end, from ${from}`);
  };
  let at = 0;
  while (at < text.length) {
    const char = text[at]!;
    const next = text[at + 1];
    if (char === '/' && next === '/') {
      const end = text.indexOf('\n', at);
      blank(at, end === -1 ? text.length : end);
      at = end === -1 ? text.length : end;
    } else if (char === '/' && next === '*') {
      const end = text.indexOf('*/', at + 2);
      if (end === -1) throw new Error(`a comment that does not end, from ${at}`);
      blank(at, end + 2);
      at = end + 2;
    } else if (char === "'" || char === '"') {
      let end = at + 1;
      for (; text[end] !== char; end++) {
        if (text[end] === '\\') end++;
        if (end >= text.length || text[end] === '\n') throw new Error(`a string that does not end, from ${at}`);
      }
      strings.set(at, end);
      blank(at + 1, end);
      at = end + 1;
    } else if (char === '`') {
      at = template(at + 1);
    } else if (char === '{') {
      depth++;
      at++;
    } else if (char === '}') {
      depth--;
      if (open.at(-1) === depth) {
        open.pop();
        at = template(at + 1);
      } else {
        at++;
      }
    } else if (char === '/' && REGEX_AFTER.test(out.slice(0, at).join('').trimEnd())) {
      let end = at + 1;
      for (let inClass = false; inClass || text[end] !== '/'; end++) {
        if (text[end] === '\\') end++;
        else if (text[end] === '[') inClass = true;
        else if (text[end] === ']') inClass = false;
        if (end >= text.length || text[end] === '\n')
          throw new Error(`a regular expression that does not end, from ${at}`);
      }
      for (end++; /[a-z]/i.test(text[end] ?? ''); end++);
      blank(at + 1, end);
      at = end;
    } else {
      at++;
    }
  }
  return { code: out.join(''), strings };
}

/** What in one source file breaks the package's boundary; empty when nothing does. */
function violations(name: string, text: string): string[] {
  const { code, strings } = mask(text);
  const line = (at: number) => code.slice(0, at).split('\n').length;
  const found: string[] = [];
  const specifier = (quote: number) => text.slice(quote + 1, strings.get(quote));
  const statements = new Set<number>();
  const clauses = new Set<number>();
  for (const match of code.matchAll(/\b(import|export)(\s+type\b)?[\w\s{},*$]*?\bfrom\s*['"]/g)) {
    const quote = match.index + match[0].length - 1;
    statements.add(match.index);
    clauses.add(quote);
    const from = specifier(quote);
    const where = `${name}:${line(match.index)}`;
    if (from.startsWith('./') || from.startsWith('../')) {
      const target = resolve(dirname(join(SRC, name)), from);
      const inside = relative(SRC, target);
      if (inside.startsWith('..') || isAbsolute(inside)) found.push(`${where} imports ${from}, outside the package`);
      else if (!from.endsWith('.ts') || !existsSync(target))
        found.push(`${where} imports ${from}, not a source of the package`);
    } else if (!allowed(from)) {
      found.push(`${where} imports ${from}, which the package may not use`);
    }
  }
  for (const match of code.matchAll(/\bimport\s*['"]/g)) {
    statements.add(match.index);
    found.push(
      `${name}:${line(match.index)} imports ${specifier(match.index + match[0].length - 1)} for its side effects`,
    );
  }
  for (const match of code.matchAll(/\bimport\b/g)) {
    if (!statements.has(match.index))
      found.push(`${name}:${line(match.index)} uses import other than a static import (import() or import.meta)`);
  }
  for (const match of code.matchAll(/\bfrom\s*['"]/g)) {
    if (!clauses.has(match.index + match[0].length - 1))
      found.push(`${name}:${line(match.index)} has a from clause outside an import or export statement`);
  }
  for (const match of code.matchAll(/(?<![.\w$])(?:require|globalThis)(?![\w$])/g))
    found.push(`${name}:${line(match.index)} uses ${match[0]}`);
  return found;
}

/**
 * The words of the business the device side may not use as code (issue-on-sessions.md「设备侧不出现业务的名字」怎么守):
 * no identifier, property or type of the package, the Dispatcher or the protocol names an Issue, a Reporter, a
 * Coordinator, a plan version or the main branch. Comments and strings are masked first: an item's contents
 * (a plan request's `via: 'reporter'`) are the server's data, carried as they are.
 */
const BUSINESS = /issue|reporter|coordinator|plan_?version|main_?branch/i;
/**
 * Words that match and are not the business: zod's own (a validation error's `issues`, `addIssue`), and one field
 * of the HTTP contract's Item (@vibench/http) that toItemView must have and always leaves null on the device.
 */
const NOT_BUSINESS = new Set(['issue', 'issues', 'addIssue', 'issueItemVersionId']);
const DEVICE_SIDE = [
  ['packages/sessions/src', SRC],
  ['apps/dispatcher/src', join(import.meta.dirname, '..', '..', '..', 'apps', 'dispatcher', 'src')],
  ['packages/protocol/src', join(import.meta.dirname, '..', '..', 'protocol', 'src')],
] as const;

function businessWords(name: string, text: string): string[] {
  const { code } = mask(text);
  const found: string[] = [];
  for (const match of code.matchAll(/[A-Za-z_$][\w$]*/g))
    if (BUSINESS.test(match[0]) && !NOT_BUSINESS.has(match[0])) found.push(`${name}:${code.slice(0, match.index).split('\n').length} ${match[0]}`);
  return found;
}

describe('the device side has no business names', () => {
  const files = DEVICE_SIDE.flatMap(([label, dir]) =>
    (readdirSync(dir, { recursive: true }) as string[])
      .filter((name) => name.endsWith('.ts'))
      .map((name) => ({ name: `${label}/${name}`, text: readFileSync(join(dir, name), 'utf8') })),
  );

  it('reads all three', () => {
    for (const [label] of DEVICE_SIDE) expect(files.some(({ name }) => name.startsWith(`${label}/`))).toBe(true);
  });

  it.each(files)('$name', ({ name, text }) => {
    expect(businessWords(name, text)).toEqual([]);
  });

  it('finds them in code, not in comments or strings', () => {
    expect(businessWords('x.ts', "const via = 'reporter'; // an Issue's session\n")).toEqual([]);
    expect(businessWords('x.ts', 'export function startReporter(issueId: string) {}\n')).toEqual([
      'x.ts:1 startReporter',
      'x.ts:1 issueId',
    ]);
    expect(businessWords('x.ts', 'type T = { mainBranch: boolean; planVersion: number; coordinator?: string };\n')).toEqual([
      'x.ts:1 mainBranch',
      'x.ts:1 planVersion',
      'x.ts:1 coordinator',
    ]);
  });
});

describe('@vibench/sessions', () => {
  it('has its sources', () => {
    expect(sources.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['index.ts', 'items.ts', 'adapters/claude/view.ts', 'adapters/codex/view.ts']),
    );
  });

  it.each(sources)('$name imports only the package, the contracts and drizzle-orm without a driver', ({ name, text }) => {
    expect(violations(name, text)).toEqual([]);
  });
});

describe('the boundary check', () => {
  it.each([
    [
      'a file of the server',
      "import { agents } from '../../../apps/server/src/agents/registry.ts';\n",
      'outside the package',
    ],
    [
      'a type from a file of the server',
      "import type { Tx } from '../../../apps/server/src/db/client.ts';\n",
      'outside the package',
    ],
    [
      'the server by name',
      "import type { SessionRow } from '@vibench/server';\n",
      '@vibench/server, which the package may not use',
    ],
    [
      'the prompts',
      "import { composeReply } from '@vibench/prompts';\n",
      '@vibench/prompts, which the package may not use',
    ],
    [
      'a type of the prompts',
      'import type { CodexDeclined } from "@vibench/prompts";\n',
      '@vibench/prompts, which the package may not use',
    ],
    [
      'a re-export of the prompts',
      "export * from '@vibench/prompts';\n",
      '@vibench/prompts, which the package may not use',
    ],
    ['node:sqlite', "import { DatabaseSync } from 'node:sqlite';\n", 'node:sqlite, which the package may not use'],
    [
      'another database driver',
      "import Database from 'better-sqlite3';\n",
      'better-sqlite3, which the package may not use',
    ],
    [
      'the driver of drizzle-orm for node:sqlite',
      "import { drizzle } from 'drizzle-orm/node-sqlite';\n",
      'drizzle-orm/node-sqlite, which the package may not use',
    ],
    [
      'a type of a driver of drizzle-orm',
      "import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';\n",
      'drizzle-orm/node-sqlite, which the package may not use',
    ],
    [
      'another driver of drizzle-orm',
      "export { drizzle } from 'drizzle-orm/better-sqlite3';\n",
      'drizzle-orm/better-sqlite3, which the package may not use',
    ],
    [
      'the migrator of a driver',
      "import { migrate } from 'drizzle-orm/node-sqlite/migrator';\n",
      'drizzle-orm/node-sqlite/migrator, which the package may not use',
    ],
    [
      'a file inside an allowed entry of drizzle-orm',
      "import { SQLiteSession } from 'drizzle-orm/sqlite-core/session';\n",
      'drizzle-orm/sqlite-core/session, which the package may not use',
    ],
    [
      'a package that only starts like an allowed one',
      "import { x } from 'drizzle-orm-extra';\n",
      'drizzle-orm-extra, which the package may not use',
    ],
    [
      'a package that only starts like zod',
      "import { zodToJsonSchema } from 'zod-to-json-schema';\n",
      'zod-to-json-schema, which the package may not use',
    ],
    ['a dynamic import', "export const load = () => import('@vibench/prompts');\n", 'import() or import.meta'],
    ['import.meta', 'export const here = import.meta.url;\n', 'import() or import.meta'],
    ['a side-effect import', "import '@vibench/prompts';\n", '@vibench/prompts for its side effects'],
    ['require', "export const prompts = require('@vibench/prompts');\n", 'uses require'],
    ['globalThis', "export const load = () => globalThis.require('x');\n", 'uses globalThis'],
    ['a relative import of a missing file', "import { db } from './db.ts';\n", 'not a source of the package'],
  ])('rejects %s', (_case, text, problem) => {
    expect(violations('probe.ts', text).join('\n')).toContain(problem);
  });

  it('accepts the contracts and drizzle-orm without a driver, and reads words in strings and comments as text', () => {
    const text = [
      "import type { SessionEvent } from '@vibench/protocol';",
      "import { z } from 'zod';",
      'import type { Item } from "@vibench/http";',
      "import { eq } from 'drizzle-orm';",
      "import { sqliteTable } from 'drizzle-orm/sqlite-core';",
      "import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';",
      "import type { SessionMessage } from '@vibench/protocol/messages';",
      "export {} from './index.ts';",
      "// import { composeReply } from '@vibench/prompts'; require('fs') and import('x') are only words here",
      "export const note = 'the server (apps/server) imports from @vibench/prompts';",
      'export const shown = (name: string) => `[请求未获支持] ${name ? `from ${name}` : "import(\'x\')"}`;',
    ].join('\n');
    expect(violations('probe.ts', text)).toEqual([]);
  });
});
