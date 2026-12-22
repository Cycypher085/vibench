import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from '@vibench/test-kit';

// Bun runs on the system's SQLite, and macOS 15, the oldest system Vibench supports, has 3.43.2. The machines that
// run these tests have a newer one, so a migration macOS 15 cannot run passes every other test (#163). This one only
// reads the SQL and only knows what is listed here: https://sqlite.org/changes.html, from 3.44.0 on.

const root = join(import.meta.dirname, '../../..');
const FOLDERS = ['apps/server/drizzle', 'packages/sessions/drizzle'];

interface Sql {
  /** Comments blanked. Offsets and lines are those of the file, here and in `code`. */
  text: string;
  /** Also what is inside quotes blanked: only keywords, names and punctuation are left. */
  code: string;
}

function parse(source: string): Sql {
  const blank = (keepQuoted: boolean) =>
    source.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`/g, (token) => {
      if (/^(?:--|\/\*)/.test(token)) return token.replace(/[^\n]/g, ' ');
      return keepQuoted ? token : token[0] + token.slice(1, -1).replace(/[^\n]/g, '_') + token[0];
    });
  return { text: blank(true), code: blank(false) };
}

const matches = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((match) => match.index);

/** Calls of the functions named by the pattern: where each starts, and where its arguments are. */
function calls({ code }: Sql, names: string) {
  return [...code.matchAll(new RegExp(`\\b(?:${names})\\s*\\(`, 'gi'))].map((match) => {
    const start = match.index + match[0].length;
    let end = start;
    for (let depth = 1; end < code.length; end += 1) {
      if (code[end] === '(') depth += 1;
      else if (code[end] === ')' && --depth === 0) break;
    }
    return { index: match.index, start, end };
  });
}

/** The arguments with everything in nested parentheses blanked, so a subquery's or another call's text is not theirs. */
function ownArguments({ code }: Sql, { start, end }: { start: number; end: number }) {
  let depth = 0;
  return [...code.slice(start, end)]
    .map((char) => {
      if (char === ')') depth -= 1;
      const own = depth === 0;
      if (char === '(') depth += 1;
      return own ? char : ' ';
    })
    .join('');
}

const AGGREGATES =
  'avg|count|group_concat|max|min|string_agg|sum|total|jsonb?_group_(?:array|object)|median|percentile(?:_cont|_disc)?';

const named = (names: string) => (sql: Sql) => calls(sql, names).map((call) => call.index);
const withArguments = (names: string, count: number) => (sql: Sql) =>
  calls(sql, names)
    .filter((call) => ownArguments(sql, call).split(',').length === count)
    .map((call) => call.index);
/** Calls whose arguments, string contents included, match. */
const calledWith = (names: string, pattern: RegExp) => (sql: Sql) =>
  calls(sql, names)
    .filter((call) => pattern.test(sql.text.slice(call.start, call.end)))
    .map((call) => call.index);

const RULES: { what: string; since: string; example: string; find: (sql: Sql) => number[] }[] = [
  {
    what: '聚合函数里的 ORDER BY',
    since: '3.44',
    example: 'SELECT json_group_array(upper(v) ORDER BY pos) FROM t',
    find: (sql) =>
      calls(sql, AGGREGATES).flatMap((call) =>
        matches(ownArguments(sql, call), /\border\s+by\b/gi).map((offset) => call.start + offset),
      ),
  },
  { what: 'string_agg', since: '3.44', example: "SELECT string_agg(v, ',') FROM t", find: named('string_agg') },
  {
    what: 'concat、concat_ws',
    since: '3.44',
    example: "SELECT concat_ws('-', v, pos) FROM t",
    find: named('concat|concat_ws'),
  },
  {
    what: 'strftime 的新格式符',
    since: '3.44，%G %g %U %V 是 3.46',
    example: "SELECT strftime('%F %T', 'now')",
    find: (sql) =>
      calls(sql, 'strftime')
        .filter(({ start, end }) => /%[eFIklpPRTuGgUV]/.test(sql.text.slice(start, end).replaceAll('%%', '')))
        .map((call) => call.index),
  },
  { what: 'jsonb 函数', since: '3.45', example: "SELECT jsonb_extract(v, '$[0]') FROM t", find: named('jsonb(?:_\\w+)?') },
  {
    what: 'json_valid 的第二个参数',
    since: '3.45',
    example: 'SELECT json_valid(v, 6) FROM t',
    find: withArguments('json_valid', 2),
  },
  { what: 'json_pretty', since: '3.46', example: 'SELECT json_pretty(v) FROM t', find: named('json_pretty') },
  {
    what: '数字里的下划线',
    since: '3.46',
    example: 'SELECT 1_000',
    find: ({ code }) => matches(code, /(?<![\w.$])\d+_\d/g),
  },
  {
    what: '日期的 ceiling、floor、end of 修饰和负的 weekday',
    since: '3.46，后两种是 3.54',
    example: "SELECT date('now', '+1 month', 'floor')",
    find: calledWith(
      'date|time|datetime|julianday|unixepoch|strftime',
      /'(?:ceiling|floor|end of [^']*|weekday\s+-[^']*)'/i,
    ),
  },
  {
    what: 'median、percentile',
    since: '3.47，还要看编译选项',
    example: 'SELECT median(pos) FROM t',
    find: named('median|percentile(?:_cont|_disc)?'),
  },
  {
    what: 'RAISE 里不是字符串的消息',
    since: '3.47',
    example: "CREATE TRIGGER g BEFORE INSERT ON t BEGIN SELECT raise(ABORT, 'no ' || new.v); END",
    find: calledWith('raise', /^[^,]*,\s*(?!'(?:[^']|'')*'\s*$)\S/),
  },
  {
    what: '->> 的负下标',
    since: '3.47，之前得到 NULL',
    example: 'SELECT v ->> -1 FROM t',
    find: ({ code }) => matches(code, /->>?\s*-\s*\d/g),
  },
  { what: 'if()', since: '3.48', example: 'SELECT if(pos, 1, 2) FROM t', find: named('if') },
  { what: '两个参数的 iif', since: '3.48', example: 'SELECT iif(pos, 1) FROM t', find: withArguments('iif', 2) },
  {
    what: 'unistr、unistr_quote',
    since: '3.50',
    example: "SELECT unistr('\\0041')",
    find: named('unistr|unistr_quote'),
  },
  {
    what: 'json_array_insert',
    since: '3.53',
    example: "SELECT json_array_insert(v, '$[0]', 1) FROM t",
    find: named('json_array_insert'),
  },
  {
    what: 'ALTER TABLE 增删约束',
    since: '3.53',
    example: 'ALTER TABLE t ALTER COLUMN v SET NOT NULL',
    find: ({ code }) =>
      matches(code, /\balter\s+table\s+\S+\s+(?:add\s+(?:constraint|check)|drop\s+constraint|alter)\b/gi),
  },
  {
    what: 'FTS5 的新选项',
    since: '3.45 到 3.48',
    example: "CREATE VIRTUAL TABLE f USING fts5(v, tokenize = 'trigram remove_diacritics 1')",
    find: calledWith(
      'fts5',
      /\b(?:tokendata|insttoken|locale|contentless_unindexed)\s*=|trigram[^'"]*\bremove_diacritics\b/i,
    ),
  },
];

function newerThanMacos15(source: string) {
  const sql = parse(source);
  return RULES.flatMap(({ what, since, find }) =>
    find(sql).map((offset) => ({
      line: source.slice(0, offset).split('\n').length,
      what: `${what}（SQLite ${since}）`,
    })),
  ).sort((a, b) => a.line - b.line);
}

it('迁移只用 macOS 15 自带的 SQLite 3.43.2 有的写法', () => {
  const files = FOLDERS.flatMap((folder) => {
    const names = readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' });
    const found = names.filter((name) => name.endsWith('.sql')).map((name) => join(folder, name)).sort();
    expect(found.length, folder).toBeGreaterThan(0);
    return found;
  });
  const hits = files.flatMap((file) =>
    newerThanMacos15(readFileSync(join(root, file), 'utf8')).map(({ line, what }) => `${file}:${line} ${what}`),
  );
  expect(hits).toEqual([]);
});

it.each(RULES)('认得出 $what', ({ what, since, example }) => {
  expect(newerThanMacos15(`-- 说明\n\n${example};`)).toContainEqual({ line: 3, what: `${what}（SQLite ${since}）` });
});

it.each([
  ['窗口函数的 ORDER BY', 'SELECT group_concat(v, char(10)) OVER (PARTITION BY g ORDER BY pos) FROM t'],
  ['先排好序的子查询', 'SELECT json_group_array(v) FROM (SELECT v FROM t ORDER BY pos)'],
  ['聚合函数参数里的子查询', 'SELECT max((SELECT v FROM u ORDER BY pos LIMIT 1)) FROM t'],
  ['注释', '-- string_agg(v ORDER BY pos)\nSELECT 1 /* json_pretty(v)\n 1_000 */'],
  ['字符串和带引号的名字', "SELECT 'it''s concat(1_0) -- x', \"if (a)\", `median (b)` FROM t"],
  ['旧的格式符和修饰', "SELECT strftime('%Y-%m-%dT%H:%M:%fZ %%T', 'now', 'weekday 1'), 'floor'"],
  [
    '旧的函数和语句',
    'CREATE TABLE IF NOT EXISTS t2 (a); SELECT iif(a, 1, 2), v ->> 0, v1_2 FROM t; ALTER TABLE `t` ADD `check_1` text',
  ],
  ['RAISE 的固定消息', "CREATE TRIGGER g BEFORE INSERT ON t BEGIN SELECT raise(ABORT, 'a, b'), raise(IGNORE); END"],
])('不误报%s', (_, source) => {
  expect(newerThanMacos15(source)).toEqual([]);
});
