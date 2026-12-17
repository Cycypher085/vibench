import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// 「Router」 is an internal word: the page only says Coordinator and Worker (kb/docs/glossary.md). In the source it
// may stand in comments and in names such as RouterBar, never as a word of its own in code, where it would be shown.
it('界面文字里没有 Router', () => {
  const root = new URL('../', import.meta.url);
  const shown = globSync(['src/**/*.{ts,tsx}', 'sw/**/*.ts', 'index.html'], { cwd: root })
    .filter((path) => !path.startsWith('src/storybook/') && !path.endsWith('.stories.tsx'))
    .flatMap((path) =>
      readFileSync(new URL(path, root), 'utf8')
        .split('\n')
        .flatMap((line, at) =>
          /\bRouter\b/.test(line) && !/^\s*(\/\/|\*|\{?\/\*)/.test(line) ? [`${path}:${at + 1} ${line.trim()}`] : [],
        ),
    );
  expect(shown).toEqual([]);
});
