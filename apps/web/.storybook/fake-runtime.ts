import path from 'node:path';
import type { Plugin } from 'vite';

const real = path.resolve(import.meta.dirname, '../src/app/runtime.ts');
const fake = path.resolve(import.meta.dirname, '../src/storybook/runtime.ts');

/**
 * Serves src/storybook/runtime.ts wherever src/app/runtime.ts is imported, however the import is
 * written: the pages and components talk to the pretend server instead of /api.
 */
export function fakeRuntime(): Plugin {
  return {
    name: 'vibench:fake-runtime',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!source.includes('runtime')) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved?.id === real ? fake : null;
    },
  };
}
