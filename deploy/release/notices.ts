import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rawGit } from '../../scripts/public-snapshot/tree.ts';

const read = (file: string) => readFileSync(file, 'utf8').trim();

// Bun's --metafile paths are relative to the app, including pnpm's nested node_modules.
function bundled(app: string): string[] {
  const graph = JSON.parse(read(join(app, 'dist/modules.json'))) as { inputs: Record<string, unknown> };
  return Object.keys(graph.inputs).flatMap((file) => {
    const dir = /^(.*\bnode_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1];
    return dir ? [join(app, dir)] : [];
  });
}

function notice(source: string, dir: string): string {
  const { name, version, license, author } = JSON.parse(read(join(dir, 'package.json')));
  const files = readdirSync(dir)
    .filter((f) => /^(licen[cs]e|notice)([.-]|$)/i.test(f))
    .sort();
  const texts = files.map((f) => read(join(dir, f)));
  // These packages publish only SPDX metadata. Include the corresponding license text too.
  if (!texts.length && license === 'Apache-2.0') texts.push(read(join(source, 'packages/noise/LICENSE.snow-apache')));
  if (!texts.length && license === 'MIT' && author?.name) {
    const mit = read(join(source, 'apps/dispatcher/LICENSE.ws'));
    texts.push('Copyright (c) ' + author.name + '\n\n' + mit.slice(mit.indexOf('Permission is hereby granted')));
  }
  if (!texts.length || texts.some((t) => !t)) throw new Error(`Missing license: ${name}@${version}`);
  return [
    `## ${name} ${version} (${license})`,
    `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`,
    ...texts,
  ].join('\n\n');
}

const PUBLIC = 'https://github.com/reorx/vibench';

/**
 * Where the source of a package built from `sha` is. Only a public snapshot with a version tag gets a link to its
 * commit. A build from the private repository says where the versions are instead: its commit is not public, and
 * `pnpm release stable` may still publish such a package under a version that then has its tag.
 */
export function sourceNote(repo: string, sha: string): string {
  const git = (...args: string[]) => rawGit(args, repo).toString().trim();
  const commit = git('rev-parse', '--verify', '--end-of-options', sha + '^{commit}');
  const snapshot = /\nSnapshot-Of: [a-f0-9]{40}$/.test(git('show', '-s', '--format=%B', commit));
  if (snapshot && git('tag', '--points-at', commit, '--list', 'v*')) return PUBLIC + '/tree/' + commit + '\n';
  return (
    PUBLIC +
    '/tags\n\n' +
    'This package was not built from a public commit. The source of a released version is the tag v<version> there.\n'
  );
}

export function writeNotices(source: string, stage: string, link: string): void {
  const apps = ['cli', 'dispatcher'].map((name) => join(source, 'apps', name));
  const license = read(join(source, 'LICENSE'));
  const bun = /^bun = "([^"]+)"/m.exec(read(join(source, 'mise.toml')))?.[1];
  if (!bun) throw new Error('Missing Bun version');
  const packages = [...new Set(apps.flatMap(bundled))].map((dir) => notice(source, dir)).sort();
  const web = read(join(stage, 'web/third-party-licenses.md'));
  if (!web || !packages.length) throw new Error('Missing third-party notices');
  const notices =
    [
      `## Bun ${bun}\n\nhttps://github.com/oven-sh/bun/blob/bun-v${bun}/LICENSE.md`,
      read(join(source, 'apps/dispatcher/THIRD_PARTY_NOTICES.md')),
      ...packages,
      web,
    ].join('\n\n') + '\n';
  writeFileSync(join(stage, 'LICENSE'), readFileSync(join(source, 'LICENSE')));
  writeFileSync(join(stage, 'SOURCE.md'), link);
  writeFileSync(join(stage, 'THIRD_PARTY_NOTICES.md'), notices);
  // Only the git archive is edited. Standalone downloads have no sibling license files.
  for (const app of apps)
    writeFileSync(
      join(app, 'src/licenses.ts'),
      'export default ' + JSON.stringify([link.trimEnd(), license, notices].join('\n\n')) + ';\n',
    );
}
