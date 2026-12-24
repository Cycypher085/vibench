import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

// Which test files `pnpm test:stories` runs, and which of them share browser pages, asked of Vitest itself.
// Files of one Vitest project take turns on its pages, and a page keeps the real mouse where the last file left it:
// lying where a story opens a panel, it keeps that panel open (kb/notes/2026-12-22-quota-panel-flaky.md).

const ROOT = join(import.meta.dirname, '..');
const STORIES_FILE = 'test/stories.test.tsx';

/** The files by the project that runs them; `stories` is the STORIES of the command. */
function filesByProject(stories: string): string[][] {
  const listed = execFileSync(
    join(ROOT, 'node_modules/.bin/vitest'),
    ['list', '--project', 'stories', '--filesOnly', '--json'],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, STORIES: stories }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const specs = JSON.parse(listed) as { file: string; projectName: string }[];
  const byProject = Map.groupBy(specs, ({ projectName }) => projectName);
  return [...byProject.values()].map((group) => group.map(({ file }) => relative(ROOT, file)).sort());
}

// Asked while this file loads, where no test's time limit runs: each starts a Vitest.
const all = filesByProject('');
const picked = filesByProject('CoordinatorQuota');

it('故事不和别的浏览器测试共用页面，每个测试文件都正好跑一次', () => {
  expect(all.find((files) => files.includes(STORIES_FILE))).toEqual([STORIES_FILE]);
  expect(all.flat().sort()).toEqual(globSync('test/**/*.test.tsx', { cwd: ROOT }).sort());
});

it('写了 STORIES：只跑故事，跳过其他浏览器测试', () => {
  expect(picked).toEqual([[STORIES_FILE]]);
});
