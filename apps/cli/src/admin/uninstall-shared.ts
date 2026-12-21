import {
  existsSync,
  fstatSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { AdminContext } from './context.ts';
import { APP_BUNDLE_ID } from './launchd.ts';

export const info = (path: string) => lstatSync(path, { throwIfNoEntry: false });
export const identity = (stat: Stats) => [stat.dev, stat.ino, stat.uid, stat.mode].join('/');
const fingerprint = (s: Stats) => [identity(s), s.size, s.ctimeMs, s.mtimeMs, s.nlink].join('/');
export const ownedFile = (s: Stats) => s.isFile() && s.uid === process.getuid!() && s.nlink === 1;
export const printable = (s: string) =>
  s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => '\\u{' + c.codePointAt(0)!.toString(16) + '}');
export const pathLine = (root: string, home: string) =>
  `export PATH="${root === join(home, '.vibench') ? '$HOME/.vibench' : root}/bin:$PATH"`;

// Work in a one-byte encoding: even a profile containing non-UTF8 bytes round-trips exactly.
const bytes = (text: string) => Buffer.from(text).toString('latin1');
export function withoutPathBlock(text: string, root: string, home: string): string {
  const block = bytes('# Vibench\n' + pathLine(root, home) + '\n');
  const index = text.indexOf(block);
  if (index < 0 || (index > 0 && text[index - 1] !== '\n') || index !== text.lastIndexOf(block)) return text;
  return text.slice(0, index) + text.slice(index + block.length);
}

// Only the exact restricted line emitted by Dispatcher commands/access.ts, including both copies of the id.
function withoutGrants(text: string, ctx: AdminContext) {
  const quote = (s: string) =>
    bytes(("'" + s.replaceAll("'", "'\\''") + "'").replaceAll('\\', '\\\\').replaceAll('"', '\\"'));
  const prefix = `restrict,command="${quote(ctx.paths.dispatcherBin)} ssh-gate --device `;
  return text
    .split(/(?<=\n)/)
    .filter((line) => {
      const grant =
        /^.*" ((?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521)) [A-Za-z0-9+/]+={0,3}) vibench:([A-Za-z0-9_-]+)\n$/.exec(
          line,
        );
      return (
        !grant || line !== `${prefix}${grant[2]} --vibench-home ${quote(ctx.home)}" ${grant[1]} vibench:${grant[2]}\n`
      );
    })
    .join('');
}

type Kind = 'path' | 'ssh' | 'preferences' | 'credentials' | 'tcc';
interface Item {
  kind: Kind;
  description: string;
  optional: boolean;
  path: string;
  target: string;
  stamp: string;
  lock?: string;
  after?: string;
}
export interface Shared {
  items: Item[];
  notices: string[];
}
const stamp = (path: string) => {
  const s = info(path);
  return s ? fingerprint(s) : '';
};
const changed = () => new Error('共享文件或目标有变化，请重新预览');

function inspectFile(ctx: AdminContext, result: Shared, kind: Exclude<Kind, 'tcc'>, path: string) {
  const { items, notices } = result;
  const source = info(path);
  const lock = kind === 'credentials' ? info(path + '.lock') : undefined;
  if (!source && !lock) return void notices.push('不存在　' + path);
  const manual = () => notices.push('需手动核对　' + path + '（链接、权限或内容无法确认）');
  for (const candidate of lock ? [path, path + '.lock'] : [path]) {
    if (existsSync(candidate) && realpathSync.native(candidate).startsWith(ctx.home + '/'))
      throw new Error('共享文件与安装目录重叠，请先移出并核对 ' + candidate);
  }
  if (source?.isSymbolicLink() && (kind !== 'path' || source.uid !== process.getuid!() || !existsSync(path)))
    return void manual();
  const target = source ? realpathSync.native(path) : path;
  const linked = target !== path;
  const stat = info(target);
  if (
    (linked && kind !== 'path') ||
    (!source && realpathSync.native(dirname(path)) !== dirname(path)) ||
    (source && (!stat || !ownedFile(stat))) ||
    (lock && !ownedFile(lock)) ||
    (stat && !(stat.mode & 0o200))
  )
    return void manual();
  const item = { kind, path, target, stamp: stamp(target) };
  if (kind === 'credentials') {
    items.push({
      ...item,
      optional: true,
      lock: stamp(path + '.lock'),
      description: `清除所有主机的本地登录和待批准申请（${path} 与 .lock）。不会撤销远端授权，可先逐台 logout`,
    });
    return;
  }
  if (kind === 'preferences') {
    items.push({ ...item, optional: true, description: `删除全局偏好 ${path}，包括自定义模型和规则` });
    return;
  }
  if (!stat || stat.size > 8 * 1024 * 1024) return void manual();
  const before = readFileSync(target).toString('latin1');
  const after = kind === 'path' ? withoutPathBlock(before, ctx.home, ctx.osHome) : withoutGrants(before, ctx);
  if (kind === 'ssh' && /ssh-gate|vibench:/.test(after)) notices.push('需手动核对　' + path + ' 中其他可能的授权行');
  if (before === after) {
    notices.push(
      (kind === 'path' &&
      (/# Vibench/.test(before) || before.includes(bytes(ctx.home)) || before.includes('.vibench/bin'))
        ? '需手动核对　重复或非标准片段 '
        : '不存在　可自动清理的行 ') + path,
    );
    return;
  }
  const other = items.find((i) => i.target === target);
  const description =
    kind === 'ssh'
      ? '移除本安装的受限 SSH 授权行 ' + path
      : '移除安装脚本添加的两行 ' +
        path +
        (linked ? ' → ' + target + '（会修改真实文件，可能在 dotfiles 仓库中）' : '');
  if (other) {
    if (other.kind !== kind) throw new Error('共享文件用途冲突 ' + path);
    other.optional ||= linked;
    other.description += '，' + description;
  } else items.push({ ...item, after, optional: linked, description });
}

export function inspectShared(ctx: AdminContext, host: boolean): Shared {
  const result: Shared = { items: [], notices: [] };
  const { osHome, paths } = ctx;
  if (host) {
    for (const name of ['.zprofile', '.bash_profile']) inspectFile(ctx, result, 'path', join(osHome, name));
    if (info(paths.app)?.isDirectory()) {
      const sign = ctx.system.signature(paths.app);
      if (!sign.invalid && !sign.unreadable && sign.signature?.identifier === APP_BUNDLE_ID)
        result.items.push({
          kind: 'tcc',
          path: paths.app,
          target: paths.app,
          stamp: stamp(paths.app),
          optional: true,
          description: '重置 Vibench.app 的全部系统隐私授权，会影响同标识的所有副本（' + APP_BUNDLE_ID + '）',
        });
      else result.notices.push('需手动核对　无法确认 Vibench.app 身份，请在系统设置中检查隐私授权');
    } else result.notices.push('不存在　可确认身份的 Vibench.app');
  }
  inspectFile(ctx, result, 'ssh', join(osHome, '.ssh/authorized_keys'));
  inspectFile(ctx, result, 'preferences', join(osHome, '.agents/coordinator.yaml'));
  inspectFile(
    ctx,
    result,
    'credentials',
    resolve(ctx.env.VIBENCH_CONFIG_DIR || join(osHome, '.config/vibench'), 'credentials.json'),
  );
  return result;
}

function check(item: Item) {
  if (stamp(item.target) !== item.stamp || (item.stamp && realpathSync.native(item.path) !== item.target))
    throw changed();
}

function replace(item: Item) {
  const tmp = join(dirname(item.target), '.vibench-' + crypto.randomUUID());
  // macOS cp -p also copies ACLs, flags and extended attributes.
  try {
    if (Bun.spawnSync(['/bin/cp', '-p', item.target, tmp], { env: { PATH: '/bin:/usr/bin' } }).exitCode !== 0)
      throw new Error('无法保留文件权限 ' + item.target);
    const copy = info(tmp)!,
      original = info(item.target)!;
    if (!ownedFile(copy) || copy.mode !== original.mode || copy.gid !== original.gid) throw changed();
    writeFileSync(tmp, Buffer.from(item.after!, 'latin1'));
    check(item);
    renameSync(tmp, item.target);
  } finally {
    if (info(tmp)) unlinkSync(tmp);
  }
}

async function apply(ctx: AdminContext, item: Item) {
  check(item);
  if (item.kind === 'tcc') {
    if (ctx.system.run(['/usr/bin/tccutil', 'reset', 'All', APP_BUNDLE_ID], 15000).code !== 0)
      throw new Error('重置系统授权失败，请检查系统设置 → 隐私与安全性');
  } else if (item.kind === 'credentials') {
    const { withCredentialLock } = await import('../login.ts');
    const lock = item.path + '.lock';
    if (stamp(lock) !== item.lock) throw changed();
    await withCredentialLock(item.path, async (fd) => {
      check(item);
      const actual = info(lock);
      if (
        !actual ||
        !ownedFile(actual) ||
        identity(actual) !== identity(fstatSync(fd)) ||
        (item.lock && stamp(lock) !== item.lock)
      )
        throw changed();
      if (item.stamp) unlinkSync(item.path);
      unlinkSync(lock);
    });
  } else if (item.kind === 'preferences') unlinkSync(item.path);
  else replace(item);
}

export function verifyShared(items: Item[]) {
  for (const item of items) {
    if (item.kind === 'tcc') continue;
    if (item.after !== undefined) {
      if (realpathSync.native(item.path) !== item.target || readFileSync(item.target).toString('latin1') !== item.after)
        throw changed();
    } else if (info(item.target) || (item.kind === 'credentials' && info(item.target + '.lock'))) throw changed();
  }
}

export async function cleanShared(ctx: AdminContext, shared: Shared, selected: Set<string>) {
  const done: Item[] = [];
  for (const item of shared.items) {
    const description = printable(item.description);
    if (!selected.has(item.path)) {
      ctx.io.out(
        '已保留　' +
          printable(item.target) +
          (item.kind === 'tcc' ? ' 的系统授权' : item.kind === 'credentials' ? ' 与 .lock' : '') +
          '\n',
      );
      continue;
    }
    ctx.io.out('正在处理　' + description + '\n');
    await apply(ctx, item);
    done.push(item);
    verifyShared([item]);
    ctx.io.out('已完成　' + description + '\n');
  }
  return done;
}
