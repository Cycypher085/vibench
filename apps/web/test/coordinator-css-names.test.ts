import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Every Coordinator and Deck stylesheet loads into the same page under `.crd`, so a base rule `.crd .x`
// written in two files makes the later one restyle the other's element (T161: 「我的消息」's `.mi` grid
// squeezed the new-Coordinator project names to 20px).
const DIRS = ['src/features/coordinator', 'src/features/deck'];
/** Shared on purpose: the line under the input, laid out in coordinator.css and extended where it is used. */
const SHARED = new Set(['under']);

/** The `.crd .<name>` base rules of one stylesheet: the selector is exactly that, alone or in a list. */
function baseNames(css: string): Set<string> {
  const names = new Set<string>();
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selectors] of bare.matchAll(/([^{}]+)\{/g)) {
    for (const selector of selectors!.split(',')) {
      const name = /^\.crd \.([\w-]+)$/.exec(selector.trim())?.[1];
      if (name) names.add(name);
    }
  }
  return names;
}

it('同一个 .crd .<类名> 的基础规则只写在一个样式表里（.under 例外）', () => {
  const owners = new Map<string, string[]>();
  for (const dir of DIRS) {
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.css'))) {
      const path = join(dir, file);
      for (const name of baseNames(readFileSync(path, 'utf8'))) {
        if (!SHARED.has(name)) owners.set(name, [...(owners.get(name) ?? []), path]);
      }
    }
  }
  const clashes = [...owners]
    .filter(([, files]) => files.length > 1)
    .map(([name, files]) => `.${name}：${files.join(' 和 ')}`);
  expect(clashes).toEqual([]);
});

it('认得出列表里的和单独的基础规则，不算带后缀的', () => {
  expect(
    baseNames('.crd .a, .crd .b:hover { x: 1 } .crd .c .d {} .crd.mobile .e {} /* .crd .f {} */ .crd .g{}'),
  ).toEqual(new Set(['a', 'g']));
});
