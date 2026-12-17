// Q2, Q8: how often each Vitest-only construct appears in the backend packages' tests, split by whether
// Bun 1.4.2's built-in `vitest` has it (probe in the session summary) — the size of the test migration.
// Run: bun q2/usage.ts <repo>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { walk } from '../lib/mirror.ts';

const repo = process.argv[2] ?? '../../..';
const packages = [
  'apps/server',
  'packages/sessions',
  'packages/coordinator',
  'packages/http',
  'packages/prompts',
  'packages/connection',
  'packages/protocol',
  'packages/home',
  'packages/noise',
];

// [label, regex, in Bun 1.4.2?]
const patterns: [string, RegExp, string][] = [
  ['vi.advanceTimersByTimeAsync', /\bvi\.advanceTimersByTimeAsync\b/g, 'missing'],
  ['vi.runAllTimersAsync / runOnlyPendingTimersAsync', /\bvi\.run(All|OnlyPending)TimersAsync\b/g, 'missing'],
  ['vi.waitFor / vi.waitUntil', /\bvi\.wait(For|Until)\b/g, 'missing'],
  ['vi.stubEnv / unstubAllEnvs', /\bvi\.(stubEnv|unstubAllEnvs)\b/g, 'missing'],
  ['vi.stubGlobal / unstubAllGlobals', /\bvi\.(stubGlobal|unstubAllGlobals)\b/g, 'missing'],
  ['vi.hoisted', /\bvi\.hoisted\b/g, 'missing'],
  ['vi.mocked', /\bvi\.mocked\b/g, 'missing'],
  [
    'vi.setSystemTime / getRealSystemTime',
    /\bvi\.(setSystemTime|getRealSystemTime)\b/g,
    'missing (jest.setSystemTime exists)',
  ],
  ['expect.soft', /\bexpect\.soft\b/g, 'missing'],
  ['expect.poll', /\bexpect\.poll\b/g, 'missing'],
  ['toMatchFileSnapshot', /\btoMatchFileSnapshot\b/g, 'missing'],
  [
    'expect(...).rejects/resolves kept in a variable, awaited later',
    /(const|let)\s+\w+\s*=\s*expect\([^;]*?\)\s*\.\s*(rejects|resolves)\b/g,
    'blocks: Bun waits for the promise right there',
  ],
  [
    'toMatchObject / objectContaining with an asymmetric matcher',
    /toMatchObject\([^;]*expect\.(stringContaining|stringMatching|objectContaining|arrayContaining|any)/g,
    'Bun writes the matcher into the received object (only matters if the object is read again)',
  ],
  ['vi.useFakeTimers', /\bvi\.useFakeTimers\b/g, 'present'],
  ['vi.useFakeTimers({ toFake })', /\bvi\.useFakeTimers\(\s*\{[^}]*toFake/g, 'present (toFake honoured? not checked)'],
  ['vi.advanceTimersByTime', /\bvi\.advanceTimersByTime\(/g, 'present'],
  ['vi.fn', /\bvi\.fn\b/g, 'present'],
  ['vi.spyOn', /\bvi\.spyOn\b/g, 'present'],
  ['vi.mock', /\bvi\.mock\(/g, 'present (worked for relay-connector)'],
  ['onTestFinished', /\bonTestFinished\b/g, 'present'],
  ['it/test.each, describe.each', /\b(it|test|describe)\.each\b/g, 'present'],
  ['it/test.skipIf / runIf', /\b(it|test|describe)\.(skipIf|runIf)\b/g, 'present'],
  ['fast-check', /from ['"]fast-check['"]/g, 'present (works)'],
];

const rows: Record<string, Record<string, number>> = {};
const files: Record<string, number> = {};
for (const pkg of packages) {
  const dir = join(repo, pkg, 'test');
  let list: string[];
  try {
    list = [...walk(dir)].filter((f) => f.endsWith('.ts'));
  } catch {
    continue;
  }
  files[pkg] = list.filter((f) => f.endsWith('.test.ts')).length;
  for (const file of list) {
    const text = readFileSync(file, 'utf8');
    for (const [label, regex] of patterns) {
      const n = text.match(regex)?.length ?? 0;
      if (!n) continue;
      rows[label] ??= {};
      rows[label]![pkg] = (rows[label]![pkg] ?? 0) + n;
    }
  }
}
const cols = Object.keys(files);
console.log(
  `| construct | Bun 1.4.2 | ${cols.map((c) => c.replace('packages/', '').replace('apps/', '')).join(' | ')} |`,
);
console.log(`|---|---|${cols.map(() => '---:').join('|')}|`);
console.log(`| test files | | ${cols.map((c) => files[c]).join(' | ')} |`);
for (const [label, , status] of patterns) {
  const r = rows[label] ?? {};
  console.log(`| ${label} | ${status} | ${cols.map((c) => r[c] ?? 0).join(' | ')} |`);
}
