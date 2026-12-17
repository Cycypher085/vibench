// Test-only: changes one module's source as it loads, for the hooks next to this file. They run in
// Node (the relay, the hosted Web's build; NODE_OPTIONS=--import) and in Bun (the Server;
// BUN_OPTIONS=--preload), whose loaders differ; a hook says only which module and what to change.
import { readFileSync } from 'node:fs';
import * as nodeModule from 'node:module';

interface Rewrite {
  module: RegExp;
  rewrite: (source: string) => string;
}

/** What this file uses of Bun.plugin; this package has Node's types only. */
interface BunRuntime {
  plugin(plugin: {
    name: string;
    setup(build: {
      onLoad(options: { filter: RegExp }, load: (args: { path: string }) => { contents: string; loader: 'ts' }): void;
    }): void;
  }): void;
}

const rewrites: Rewrite[] = [];

/** `module` matches the file's path. A rewrite that throws makes the import of the module fail. */
export function rewriteOnLoad(module: RegExp, rewrite: (source: string) => string): void {
  const bun = (globalThis as { Bun?: BunRuntime }).Bun;
  if (!bun) {
    nodeModule.registerHooks({
      load(url, context, nextLoad) {
        const result = nextLoad(url, context);
        if (!url.startsWith('file:') || !module.test(new URL(url).pathname)) return result;
        return { ...result, source: rewrite(String(result.source)) };
      },
    });
    return;
  }
  rewrites.push({ module, rewrite });
  // Bun gives a file to the first plugin that matches it and to no other, so whichever that is
  // applies every rewrite asked for the file.
  bun.plugin({
    name: 'vibench-e2e:rewrite-on-load',
    setup(build) {
      build.onLoad({ filter: module }, ({ path }) => ({
        contents: rewrites
          .filter((each) => each.module.test(path))
          .reduce((source, each) => each.rewrite(source), readFileSync(path, 'utf8')),
        loader: 'ts',
      }));
    },
  });
}
