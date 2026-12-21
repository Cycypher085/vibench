import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// 「Router」 is an internal word: the page only says Coordinator and Worker (kb/docs/glossary.md). In the source it
// The inspect-only heading names the actual Router brief. Elsewhere only comments and identifiers may use it.
it('界面文字里没有 Router', () => {
  const root = new URL('../', import.meta.url);
  const shown = globSync(['src/**/*.{ts,tsx}', 'sw/**/*.ts', 'index.html'], { cwd: root })
    .filter((path) => !path.startsWith('src/storybook/') && !path.endsWith('.stories.tsx'))
    .flatMap((path) =>
      readFileSync(new URL(path, root), 'utf8')
        .split('\n')
        .flatMap((line, at) => {
          const visible = path === 'src/lib/inspect-context.ts' ? line.replace("'Router 启动简报'", '') : line;
          return /\bRouter\b/.test(visible) && !/^\s*(\/\/|\*|\{?\/\*)/.test(line)
            ? [`${path}:${at + 1} ${line.trim()}`]
            : [];
        }),
    );
  expect(shown).toEqual([]);
});
