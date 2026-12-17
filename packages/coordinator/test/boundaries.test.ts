import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';

// The package runs without the server (kb/plans/coordinator/index.md「两处要守住的通用性」), and its
// control layer reaches the sessions only through the Router's run (K18). Its sources import each
// other, the contracts (@vibench/protocol), the words (@vibench/prompts), the sessions package and
// drizzle-orm without a driver. Nothing of apps/. Under src/control/ and src/tools/ nothing imports the
// sessions package but router-harness.ts: the Router's agent loop can be swapped. The four layers depend
// only downwards (kb/docs/coordinator/foundation/02-modules.md): the control layer, the work layer, the
// Composer, the Components; the files at the top of src/ belong to none of them. Only static imports,
// so that nothing gets past this check. The same mask as packages/sessions/test/boundaries.test.ts.

const SRC = join(import.meta.dirname, '..', 'src');
const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((name) => name.endsWith('.ts'))
  .map((name) => ({ name: relative(SRC, join(SRC, name)), text: readFileSync(join(SRC, name), 'utf8') }));
const SESSIONS = '@vibench/sessions';
/** The packages the sources may import, without subpaths but the protocol's. */
const PACKAGES = ['@vibench/prompts', SESSIONS, 'drizzle-orm', 'drizzle-orm/sqlite-core', 'zod'];
const allowed = (from: string) =>
  PACKAGES.includes(from) || from === '@vibench/protocol' || from.startsWith('@vibench/protocol/');
/** The layers, top first, by directory: each may import only its own and those below it. */
const LAYERS = [
  { name: 'the control layer', dirs: ['control/', 'tools/', 'clocks/'] },
  { name: 'the work layer', dirs: ['workers/'] },
  { name: 'the Composer', dirs: ['composer/'] },
  { name: 'the Components', dirs: ['components/'] },
];
/** The layer of a source (its index in LAYERS), or -1 for a file at the top of src/. */
const layerOf = (name: string) => LAYERS.findIndex(({ dirs }) => dirs.some((dir) => name.startsWith(dir)));

/** The control layer, the tools and the clocks: the sessions package only through the Router's run. */
const behindTheSeam = (name: string) =>
  (name.startsWith('control/') || name.startsWith('tools/') || name.startsWith('clocks/')) &&
  name !== 'control/router-harness.ts';

interface Masked {
  /** The source with comments, the text of strings and templates and regular expressions blanked, same length and lines. */
  code: string;
  /** Each quoted string: where its text starts and ends. */
  strings: Map<number, number>;
}
/** Before a `/` that starts a regular expression rather than divides. */
const REGEX_AFTER =
  /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await))$/;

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
  const workerClientRestricted =
    !name.startsWith('workers/') && name !== 'index.ts' && name !== 'control/router-harness.ts';
  if (workerClientRestricted && /\bhost\s*\??\.\s*sessions\b/.test(code))
    found.push(name + ' uses unrestricted Worker sessions');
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
      if (workerClientRestricted && inside === 'workers/sessions.ts' && /\bworkerSessions\b|\*/.test(match[0]))
        found.push(where + ' imports unrestricted Worker sessions');
      if (inside.startsWith('..') || isAbsolute(inside)) found.push(`${where} imports ${from}, outside the package`);
      else if (!from.endsWith('.ts') || !existsSync(target))
        found.push(`${where} imports ${from}, not a source of the package`);
      else {
        const [mine, theirs] = [layerOf(name), layerOf(inside)];
        if (mine >= 0 && theirs >= 0 && theirs < mine)
          found.push(`${where} imports ${from}: ${LAYERS[mine]!.name} depends upwards on ${LAYERS[theirs]!.name}`);
      }
    } else if (!allowed(from) && !(name.startsWith('preference/') && from === 'js-yaml')) {
      found.push(`${where} imports ${from}, which the package may not use`);
    } else if (from === SESSIONS && behindTheSeam(name)) {
      found.push(`${where} imports ${from} behind the Router's run`);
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

describe('@vibench/coordinator', () => {
  it('has its sources, the Router harness among them', () => {
    expect(sources.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['index.ts', 'schema.ts', 'store.ts', 'control/router.ts', 'control/router-harness.ts']),
    );
  });

  it.each(sources)(
    '$name imports only what the package may, the sessions only from the harness, no layer above its own',
    ({ name, text }) => {
      expect(violations(name, text)).toEqual([]);
    },
  );
});

describe('the boundary check', () => {
  it('allows js-yaml only in preference/', () => {
    const input = "import { load } from 'js-yaml';";
    expect(violations('preference/parse.ts', input)).toEqual([]);
    expect(violations('tools/table.ts', input)).toHaveLength(1);
  });
  it.each([
    [
      'tools/table.ts',
      'unrestricted worker sessions',
      "import { workerSessions as raw } from '../workers/sessions.ts';\n",
      'unrestricted Worker sessions',
    ],
    [
      'reads.ts',
      'direct worker session access',
      'const s = host.sessions?.get(id, tx);\n',
      'unrestricted Worker sessions',
    ],
    [
      'control/x.ts',
      'a file of the server',
      "import { x } from '../../../../apps/server/src/db/client.ts';\n",
      'outside the package',
    ],
    [
      'x.ts',
      'the server by name',
      "import type { Tx } from '@vibench/server';\n",
      '@vibench/server, which the package may not use',
    ],
    ['x.ts', 'the sessions testing entry', "import { FakeRunner } from '@vibench/sessions/testing';\n", 'may not use'],
    [
      'x.ts',
      'node:sqlite',
      "import { DatabaseSync } from 'node:sqlite';\n",
      'node:sqlite, which the package may not use',
    ],
    ['x.ts', 'a driver of drizzle-orm', "import { drizzle } from 'drizzle-orm/node-sqlite';\n", 'may not use'],
    [
      'control/delivery.ts',
      'the sessions in the control layer',
      "import { createSessions } from '@vibench/sessions';\n",
      'behind the Router',
    ],
    [
      'control/thread.ts',
      'a type of the sessions in the control layer',
      "import type { Sessions } from '@vibench/sessions';\n",
      'behind the Router',
    ],
    [
      'tools/table.ts',
      'the sessions in the tools',
      "export type { Sessions } from '@vibench/sessions';\n",
      'behind the Router',
    ],
    ['x.ts', 'a dynamic import', "export const load = () => import('@vibench/sessions');\n", 'import() or import.meta'],
    ['x.ts', 'a side-effect import', "import '@vibench/sessions';\n", 'for its side effects'],
    ['x.ts', 'require', "export const s = require('@vibench/sessions');\n", 'uses require'],
    ['x.ts', 'a relative import of a missing file', "import { db } from './db.ts';\n", 'not a source of the package'],
    [
      'clocks/stall.ts',
      'the sessions in the clocks',
      "import type { SessionState } from '@vibench/sessions';\n",
      'behind the Router',
    ],
    [
      'clocks/quiet.ts',
      'the Worker sessions in the clocks',
      "import { workerSessions } from '../workers/sessions.ts';\n",
      'unrestricted Worker sessions',
    ],
    ['clocks/idle.ts', 'host.sessions in the clocks', 'const s = ctx.host.sessions;\n', 'unrestricted Worker sessions'],
    [
      'workers/stall.ts',
      'the clocks from the work layer',
      "import { runClocks } from '../clocks/index.ts';\n",
      'the work layer depends upwards on the control layer',
    ],
    [
      'composer/batch.ts',
      'the control layer',
      "import { pendingForRouter } from '../control/thread.ts';\n",
      'the Composer depends upwards on the control layer',
    ],
    [
      'composer/tools.ts',
      'a re-export of the control layer',
      "export type { RouterRun } from '../control/router.ts';\n",
      'the Composer depends upwards on the control layer',
    ],
    [
      'components/status.ts',
      'the tools',
      "import type { ToolDef } from '../tools/table.ts';\n",
      'the Components depends upwards on the control layer',
    ],
    [
      'components/decisions.ts',
      'the Composer',
      "import { cut } from '../composer/truncate.ts';\n",
      'the Components depends upwards on the Composer',
    ],
  ])('rejects in %s %s', (name, _case, text, problem) => {
    expect(violations(name, text).join('\n')).toContain(problem);
  });

  it('accepts a layer depending downwards, on its own directory and on the files at the top of src/', () => {
    const down = [
      "import { attemptText } from '../composer/attempt.ts';",
      "import { statusView } from '../components/status.ts';",
      "import { insertEntry } from '../store.ts';",
    ].join('\n');
    expect(violations('control/delivery.ts', down)).toEqual([]);
    expect(violations('tools/router-tools.ts', down)).toEqual([]);
    expect(violations('clocks/stall.ts', "import { readWorkers } from '../reads.ts';\n")).toEqual([]);
    expect(violations('composer/attempt.ts', "import { statusView } from '../components/status.ts';\n")).toEqual([]);
    expect(violations('composer/tools.ts', "import { cut } from './truncate.ts';\n")).toEqual([]);
    expect(violations('components/status.ts', "import { recentDecisions } from './decisions.ts';\n")).toEqual([]);
    expect(violations('context.ts', "import type { RouterRun } from './control/router.ts';\n")).toEqual([]);
  });

  it('accepts the sessions in the harness and at the top, and reads words in strings and comments as text', () => {
    expect(violations('control/router-harness.ts', "import type { Sessions } from '@vibench/sessions';\n")).toEqual([]);
    expect(violations('index.ts', "import type { Sessions } from '@vibench/sessions';\n")).toEqual([]);
    const text = [
      "import type { AgentId } from '@vibench/protocol';",
      "import { composeRouterBatch } from '@vibench/prompts';",
      "import { eq } from 'drizzle-orm';",
      "import { sqliteTable } from 'drizzle-orm/sqlite-core';",
      "// import { createSessions } from '@vibench/sessions'; require('x') is only words here",
      "export const note = 'the server (apps/server) imports from @vibench/sessions';",
    ].join('\n');
    expect(violations('control/delivery.ts', text)).toEqual([]);
  });
});
