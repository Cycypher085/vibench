// Whether the relay's package changes between two commits, for deploy_all.sh (kb/docs/deployment.md「一次发布全部」):
//   node deploy/hosted/relay-changes.ts <online commit> <commit to release>   → one JSON line {changed, reasons}
// Judged by what relayBuild (cli.ts) puts into the package, not by a list of paths:
//   - the bundle: each commit is `git archive`d as the build does and esbuild bundles every module of
//     apps/relay/src with what they import from the workspace, third-party packages left external. The outputs are
//     compared, so what the bundle does not use (API_VERSION next to TUNNEL_VERSION, packages/http's types, comments)
//     does not count;
//   - the third-party packages bundled: from the lockfile, the packages the relay's modules import and their
//     dependencies, by version. A package's peers are not followed: the user provides them, and when the relay's
//     modules import one it is a direct import already. The builder's esbuild counts too: both commits are bundled
//     here with this checkout's esbuild, so a new esbuild changing the bundle would not show otherwise;
//   - what is copied in as is (the migrations) and the builder itself (Node's version, relay-admin, esbuild's options).
// The lockfile copied into the package (dependency-lock.yaml) is only for reading, so it does not count.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { build, type Plugin } from 'esbuild';

/** The directory relayBuild bundles from: every module in it counts, entry point or not. */
export const RELAY_SOURCE = 'apps/relay/src';
/** What relayBuild copies into the package as it is, and the builder itself. */
export const RELAY_COPIED = ['apps/relay/drizzle', 'deploy/hosted/cli.ts'];

export type Changes = { changed: boolean; reasons: string[] };
/** A third-party package a module imports, and the workspace directory (lockfile importer) of that module. */
export type Import = { dir: string; name: string };
/** The builder's (cli.ts's) third-party imports: a root devDependency. */
export const BUILDER_IMPORTS: Import[] = [{ dir: '.', name: 'esbuild' }];
type Analysis = { outputs: Record<string, string>; inputs: string[]; imports: Import[]; lock: string };
type Lock = { [key: string]: Lock | string };

function run(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')}: ${result.stderr || result.error}`);
  return result.stdout;
}

/** The workspace's packages by name → directory: pnpm-workspace.yaml's `packages:` (`dir/*` or a directory). */
function workspaces(root: string): Map<string, string> {
  const lines = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8').split('\n');
  const start = lines.findIndex((line) => /^packages:\s*$/.test(line));
  const globs: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const item = /^\s+-\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line);
    if (!item) break;
    globs.push(item[1]);
  }
  const dirs = globs.flatMap((glob) => {
    if (!glob.includes('*')) return [glob];
    if (!/^[^*]+\/\*$/.test(glob)) throw new Error(`pnpm-workspace.yaml: ${glob} is not \`dir/*\``);
    const parent = glob.slice(0, -2);
    return readdirSync(join(root, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`);
  });
  const packages = new Map<string, string>();
  for (const dir of dirs) {
    const manifest = join(root, dir, 'package.json');
    if (existsSync(manifest)) packages.set(JSON.parse(readFileSync(manifest, 'utf8')).name, dir);
  }
  return packages;
}

function modules(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter(
      (entry) => entry.isFile() && /\.[cm]?[jt]s$/.test(entry.name) && !/\.(d|test)\.[cm]?[jt]s$/.test(entry.name),
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

const packageName = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

/** Bundles the relay's modules of a checkout (`root`, a real path), the workspace linked as pnpm does it. */
async function bundle(root: string): Promise<Omit<Analysis, 'lock'>> {
  const packages = workspaces(root);
  for (const [name, dir] of packages) {
    mkdirSync(dirname(join(root, 'node_modules', name)), { recursive: true });
    symlinkSync(join(root, dir), join(root, 'node_modules', name));
  }
  const dirs = [...packages.values()].sort((a, b) => b.length - a.length);
  const owner = (file: string) => dirs.find((dir) => relative(root, file).startsWith(dir + '/')) ?? '.';
  const imports = new Map<string, Import>();
  const thirdParty: Plugin = {
    name: 'third-party',
    setup(b) {
      b.onResolve({ filter: /^[^./]/ }, (args) => {
        if (args.kind === 'entry-point') return undefined;
        if (args.path.startsWith('node:') || builtinModules.includes(args.path)) return { external: true };
        const name = packageName(args.path);
        if (packages.has(name)) return undefined;
        const dir = owner(args.importer);
        imports.set(`${dir}\0${name}`, { dir, name });
        return { external: true };
      });
    },
  };
  const result = await build({
    entryPoints: modules(join(root, RELAY_SOURCE)),
    absWorkingDir: root,
    outdir: join(root, 'out'),
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    write: false,
    metafile: true,
    logLevel: 'silent',
    plugins: [thirdParty],
  });
  const outputs = Object.fromEntries(
    result.outputFiles
      .map((file) => [relative(root, file.path), createHash('sha256').update(file.contents).digest('hex')])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  return { outputs, inputs: Object.keys(result.metafile.inputs).sort(), imports: [...imports.values()] };
}

async function analyze(repo: string, commit: string): Promise<Analysis> {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-relay-changes-')));
  try {
    const root = join(scratch, 'source');
    mkdirSync(root);
    run('git', ['archive', '--format=tar', '--output', join(scratch, 'source.tar'), commit], repo);
    run('tar', ['-xf', join(scratch, 'source.tar'), '-C', root], repo);
    return { ...(await bundle(root)), lock: readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8') };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** pnpm-lock.yaml as nested maps: block mappings only; flow values stay text, list items are left out. */
export function parseLock(text: string): Lock {
  const root: Lock = {};
  const stack: { indent: number; node: Lock }[] = [{ indent: -1, node: root }];
  for (const line of text.split('\n')) {
    const body = line.trimStart();
    if (!body || body.startsWith('#') || body.startsWith('- ')) continue;
    const indent = line.length - body.length;
    while (stack[stack.length - 1].indent >= indent) stack.pop();
    let key: string;
    let rest: string;
    if (body[0] === "'" || body[0] === '"') {
      const end = body.indexOf(body[0], 1);
      key = body.slice(1, end);
      rest = body.slice(end + 1);
    } else {
      const colon = body.endsWith(':') && !body.includes(': ') ? body.length - 1 : body.indexOf(': ');
      key = body.slice(0, colon);
      rest = body.slice(colon);
    }
    const value = rest.replace(/^:\s*/, '').replace(/^(['"])(.*)\1$/, '$2');
    const parent = stack[stack.length - 1].node;
    if (value === '') {
      const node: Lock = {};
      parent[key] = node;
      stack.push({ indent, node });
    } else parent[key] = value === '{}' ? {} : value;
  }
  return root;
}

const map = (value: Lock | string | undefined): Lock => (typeof value === 'object' ? value : {});
const stripPeers = (version: string) => version.replace(/\(.*$/, '');
/** A dependency's snapshot key: `name@version`, or for an alias the version itself, which names the real package. */
const snapshotKey = (name: string, version: string) =>
  stripPeers(version).includes('@') ? version : `${name}@${version}`;

/** The third-party packages bundled for these imports, as sorted `name@version`. */
export function relayDependencies(lockText: string, imports: Import[]): string[] {
  const lock = parseLock(lockText);
  const [importers, packages, snapshots] = [map(lock.importers), map(lock.packages), map(lock.snapshots)];
  const found = new Set<string>();
  const walk = (key: string) => {
    if (found.has(key)) return;
    found.add(key);
    const peers = map(map(packages[stripPeers(key)]).peerDependencies);
    for (const field of ['dependencies', 'optionalDependencies']) {
      for (const [name, version] of Object.entries(map(map(snapshots[key])[field]))) {
        if (!(name in peers) && typeof version === 'string') walk(snapshotKey(name, version));
      }
    }
  };
  for (const { dir, name } of imports) {
    const importer = map(importers[dir]);
    const declared = ['dependencies', 'optionalDependencies', 'devDependencies']
      .map((field) => map(map(importer[field])[name]).version)
      .find((version) => typeof version === 'string');
    if (typeof declared !== 'string') found.add(`${name}@（${dir} 的锁文件里没有）`);
    else if (!declared.startsWith('link:')) walk(snapshotKey(name, declared));
  }
  return [...new Set([...found].map(stripPeers))].sort();
}

function changedPaths(repo: string, base: string, target: string, paths: string[]): string[] {
  if (!paths.length) return [];
  return run('git', ['diff', '--name-only', base, target, '--', ...paths], repo)
    .split('\n')
    .filter(Boolean);
}

const list = (items: string[]) =>
  items.length > 5 ? `${items.slice(0, 5).join('、')} 等 ${items.length} 个` : items.join('、');

export async function relayChanges(repo: string, base: string, target: string): Promise<Changes> {
  const before = await analyze(repo, base);
  const after = await analyze(repo, target);
  const reasons: string[] = [];
  if (JSON.stringify(before.outputs) !== JSON.stringify(after.outputs)) {
    const files = changedPaths(repo, base, target, [...new Set([...before.inputs, ...after.inputs])]);
    reasons.push(`代码：${files.length ? list(files) : '打包结果变了'}`);
  }
  const old = relayDependencies(before.lock, [...before.imports, ...BUILDER_IMPORTS]);
  const now = relayDependencies(after.lock, [...after.imports, ...BUILDER_IMPORTS]);
  const gone = old.filter((key) => !now.includes(key));
  const added = now.filter((key) => !old.includes(key));
  if (gone.length || added.length) reasons.push(`依赖：${list(gone) || '（无）'} → ${list(added) || '（无）'}`);
  const copied = changedPaths(repo, base, target, RELAY_COPIED);
  if (copied.length) reasons.push(`原样进包：${list(copied)}`);
  return { changed: reasons.length > 0, reasons };
}

if (import.meta.main) {
  const [base, target] = process.argv.slice(2);
  if (!base || !target) {
    console.error('用法：node deploy/hosted/relay-changes.ts <线上的提交> <要发布的提交>');
    process.exit(2);
  }
  relayChanges(process.cwd(), base, target).then(
    (changes) => console.log(JSON.stringify(changes)),
    (error: Error) => {
      console.error(`判断中转要不要发失败：${error.message}`);
      process.exitCode = 1;
    },
  );
}
