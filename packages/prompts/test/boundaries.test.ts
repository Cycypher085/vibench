import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';

// The package runs in the server (Node), the Storybook fake server (the browser), the e2e checks and
// the command line (Bun): it is pure functions and text. No module of Node or the apps, no IO, no
// clock or randomness; of the other packages only types, and the attachment placeholders.

const SRC = join(import.meta.dirname, '..', 'src');
const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((name) => name.endsWith('.ts'))
  .map((name) => ({ name: relative(SRC, join(SRC, name)), text: readFileSync(join(SRC, name), 'utf8') }));
/** What the package may import from outside itself, and whether only types. */
const ALLOWED: Record<string, 'types' | 'values'> = {
  '@vibench/http': 'types',
  '@vibench/protocol': 'types',
  '@vibench/connection/attachments': 'values',
};
/** Globals that reach outside the function (network, files, storage, the host), run code, or are not pure. */
const GLOBALS = [
  'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'BroadcastChannel', 'navigator', 'location',
  'process', 'Buffer', 'require', 'module', '__dirname', '__filename', 'globalThis', 'window', 'self', 'document',
  'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'Bun', 'Deno', 'eval', 'Function', 'setTimeout',
  'setInterval', 'setImmediate', 'queueMicrotask', 'Date', 'crypto', 'performance', 'console',
];
const GLOBAL = new RegExp(`(?<![.\\w$])(?:${GLOBALS.join('|')}|Math\\s*\\.\\s*random)(?![\\w$])`, 'g');
/** Before a `/` that starts a regular expression rather than divides. */
const REGEX_AFTER = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await))$/;

interface Masked {
  /** The source with comments, the text of strings and templates and regular expressions blanked, same length and lines. */
  code: string;
  /** Each quoted string: where its text starts and ends. */
  strings: Map<number, number>;
}

/** Blanks everything that is not code, so a word in a comment, a prompt or a pattern is not read as code. */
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
        if (end >= text.length || text[end] === '\n') throw new Error(`a regular expression that does not end, from ${at}`);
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
      else if (!from.endsWith('.ts') || !existsSync(target)) found.push(`${where} imports ${from}, not a source of the package`);
    } else if (!(from in ALLOWED)) {
      found.push(`${where} imports ${from}, which the package may not use`);
    } else if (ALLOWED[from] === 'types' && !match[2]) {
      found.push(`${where} imports ${from} for more than types`);
    }
  }
  for (const match of code.matchAll(/\bimport\s*['"]/g)) {
    statements.add(match.index);
    found.push(`${name}:${line(match.index)} imports ${specifier(match.index + match[0].length - 1)} for its side effects`);
  }
  for (const match of code.matchAll(/\bimport\b/g)) {
    if (!statements.has(match.index)) found.push(`${name}:${line(match.index)} uses import other than a static import (import() or import.meta)`);
  }
  for (const match of code.matchAll(/\bfrom\s*['"]/g)) {
    if (!clauses.has(match.index + match[0].length - 1)) found.push(`${name}:${line(match.index)} has a from clause outside an import or export statement`);
  }
  for (const match of code.matchAll(GLOBAL)) found.push(`${name}:${line(match.index)} uses ${match[0]}`);
  return found;
}

describe('@vibench/prompts', () => {
  it('has its sources', () => {
    expect(sources.map(({ name }) => name)).toContain('index.ts');
    expect(sources.length).toBeGreaterThan(20);
  });

  it.each(sources)('$name stays inside the boundary: only the package, types of the contracts and the attachment rules, no IO', ({ name, text }) => {
    expect(violations(name, text)).toEqual([]);
  });
});

describe('the boundary check', () => {
  it.each([
    ['a module of Node', "import { readFileSync } from 'node:fs';\n", 'node:fs, which the package may not use'],
    ['Buffer', "export const bytes = Buffer.from('x');\n", 'uses Buffer'],
    ['fs in single quotes', "import { readFileSync } from 'fs';\n", 'fs, which the package may not use'],
    ['fs in double quotes', 'import { readFileSync } from "fs";\n', 'fs, which the package may not use'],
    ['a re-export of fs', "export * from 'fs';\n", 'fs, which the package may not use'],
    ['a dynamic import', "export const load = () => import('fs');\n", 'import() or import.meta'],
    ['import.meta', 'export const here = import.meta.url;\n', 'import() or import.meta'],
    ['a side-effect import', "import 'fs';\n", 'fs for its side effects'],
    ['a side-effect import of the package', 'import "./text.ts";\n', './text.ts for its side effects'],
    ['fetch', "export const load = () => fetch('https://example.invalid');\n", 'uses fetch'],
    ['fetch through globalThis', "export const load = () => globalThis.fetch('https://example.invalid');\n", 'uses globalThis'],
    ['a WebSocket', "export const open = () => new WebSocket('wss://example.invalid');\n", 'uses WebSocket'],
    ['require', "export const fs = require('fs');\n", 'uses require'],
    ['process', 'export const home = process.env.HOME;\n', 'uses process'],
    ['the clock', 'export const now = () => Date.now();\n', 'uses Date'],
    ['randomness', 'export const roll = () => Math.random();\n', 'uses Math.random'],
    ['a relative import out of the package', "import { db } from '../../../apps/server/src/db/client.ts';\n", 'outside the package'],
    ['a relative import of a missing file', "import { db } from './db.ts';\n", 'not a source of the package'],
    ['values of a contract', "import { API_VERSION } from '@vibench/connection';\n", 'which the package may not use'],
    ['values of a types-only contract', "import { type PromptKey, PROMPT_KEYS } from '@vibench/http';\n", 'for more than types'],
  ])('rejects %s', (_case, text, problem) => {
    expect(violations('probe.ts', text).join('\n')).toContain(problem);
  });

  it('reads words in strings, templates, comments and patterns as text, not code', () => {
    const text = [
      "import type { PromptVariable } from \"@vibench/http\";",
      "import { isBlank } from './text.ts';",
      "export { isBlank } from './text.ts';",
      "// fetch the plan; import('fs') and Date.now() are only words here",
      "/* process.env, require('fs') */",
      'export const run = "Before starting, run git fetch origin, then import \'fs\' from the docs.";',
      "export const note = (path: string) => `Read ${path ? `the file at ${path}` : \"nothing (don't fetch)\"}; import('x')`;",
      "export const lines = (text: string) => text.split(/\\r?\\n|'|\"|`/).length / 2;",
    ].join('\n');
    expect(violations('probe.ts', text)).toEqual([]);
  });
});
