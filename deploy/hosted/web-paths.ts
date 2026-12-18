// Resolve the selected commit, including build-time dependencies. Never read the
// checkout's manifests: --ref may predate a newly added workspace package.
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';

const target = process.argv[2];
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
const packages = new Map<string, string>();
const manifests = new Map<string, Record<string, Record<string, string>>>();
for (const file of git('ls-tree', '-r', '--name-only', '-z', target, 'apps', 'packages').split('\0')) {
  if (!/^(apps|packages)\/[^/]+\/package\.json$/.test(file)) continue;
  const manifest = JSON.parse(git('show', target + ':' + file));
  if (packages.has(manifest.name)) throw Error('工作区包名重复：' + manifest.name);
  packages.set(manifest.name, dirname(file));
  manifests.set(dirname(file), manifest);
}

const paths = new Set(['apps/web']);
for (const dir of paths) {
  const manifest = manifests.get(dir);
  if (!manifest) throw Error(target + ' 缺少 ' + dir + '/package.json');
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [name, version] of Object.entries(manifest[field] ?? {})) {
      const path = packages.get(name);
      if (path) paths.add(path);
      else if (version.startsWith('workspace:'))
        throw Error(dir + '/package.json 找不到工作区依赖 ' + name + '（' + version + '）');
    }
  }
}
console.log([...paths].join('\n'));
