import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, openSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [group, ...args] = process.argv.slice(2);
const host =
  process.env.VIBENCH_REMOTE_TEST_HOST ||
  spawnSync('git', ['config', '--local', '--get', 'vibench.remoteTestHost'], { encoding: 'utf8' }).stdout.trim();
const options = ['-T', '-oBatchMode=yes', '-oConnectTimeout=5', '-oServerAliveInterval=3', '-oServerAliveCountMax=2'];
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
const script = readFileSync(join(import.meta.dirname, 'remote-test-host.sh'), 'utf8');
const id = randomUUID();
const dir = resolve('tmp/test-runs/remote-' + id);
const local = [
  'pnpm',
  group === 'unit' ? 'test' : 'test:' + group,
  ...args.map((s) => (/^[\w./~-]+$/.test(s) ? s : quote(s))),
].join(' ');
const admin = group === 'status' || group === 'clean';

function snapshot() {
  const index = join(dir, 'index');
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8', env: { ...process.env, GIT_INDEX_FILE: index } }).trim();
  const head = git('rev-parse', 'HEAD');
  const source = execFileSync('git', ['rev-parse', '--git-path', 'index'], { encoding: 'utf8' }).trim();
  if (existsSync(source)) copyFileSync(source, index);
  else git('read-tree', head);
  const staged = git('write-tree');
  git('add', '-A');
  const tree = git('write-tree');
  rmSync(index);
  return { head, staged, tree, git };
}

let interrupted = false;
let active: ReturnType<typeof spawn> | undefined;
function interrupt() {
  interrupted = true;
  active?.stdin?.end();
}
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);

async function remote(...args: string[]) {
  const command = ['bash', '-c', script, 'remote-test', ...args].map(quote).join(' ');
  const child = spawn('ssh', [...options, host, command], { stdio: ['pipe', 'inherit', 'inherit'] });
  active = child;
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  active = undefined;
  if (code !== 0 || interrupted) throw Error('远端连接或准备失败，退出码 ' + code);
}

// Enumerate trees, never commit ancestry. Even the first transfer must not
// include earlier revisions of files that are no longer in the checkout.
function upload(head: string, trees: string[], base: string) {
  const ssh = [...options, host];
  const objects = execFileSync('git', ['rev-list', '--objects', '--no-object-names', ...trees], {
    encoding: 'utf8',
    maxBuffer: 32 << 20,
  });
  const known = new Set(
    execFileSync(
      'ssh',
      [...ssh, 'cd vibench-remote/repo.git && git cat-file --batch-all-objects --batch-check="%(objectname)"'],
      { encoding: 'utf8', maxBuffer: 32 << 20 },
    ).split('\n'),
  );
  const missing = [head, base, ...objects.split('\n')].filter((oid) => oid && !known.has(oid));
  if (!missing.length) return;
  const file = join(dir, 'snapshot.pack');
  const fd = openSync(file, 'w+', 0o600);
  try {
    execFileSync('git', ['pack-objects', '--stdout', '--no-reuse-delta', '--window=0'], {
      input: missing.join('\n') + '\n',
      stdio: ['pipe', fd, 'inherit'],
    });
  } finally {
    closeSync(fd);
  }
  const input = openSync(file, 'r');
  try {
    execFileSync('ssh', [...ssh, 'cd vibench-remote/repo.git && git index-pack --stdin'], {
      stdio: [input, 'ignore', 'inherit'],
    });
  } finally {
    closeSync(input);
    rmSync(file);
  }
}

async function main() {
  if (!host) throw Error("请先配置测试机，运行 git config --local vibench.remoteTestHost '<账号>@<主机>'");
  if (!/^(?:[\w][\w.-]*@)?[\w][\w.-]*$/.test(host)) throw Error('测试机地址无效，请使用 <账号>@<主机>');
  if (
    !['unit', 'stories', 'hosted', 'deploy', 'all', 'status', 'clean'].includes(group) ||
    (args.length && (!['unit', 'hosted'].includes(group) || args[0] !== '--changed' || args.length > 2))
  ) {
    console.error(
      '用法 pnpm test:remote <unit|stories|hosted|deploy|all|status|clean>（unit 和 hosted 支持 --changed [基准]）',
    );
    return 2;
  }
  if (admin) {
    await remote(group);
    return 0;
  }
  await remote('prepare');
  mkdirSync(dir, { recursive: true });
  const start = Date.now();
  const before = snapshot();
  const { git, head, tree, staged } = before;
  const headTree = git('rev-parse', head + '^{tree}');
  const baseTree = args[1] ? git('rev-parse', '--verify', '--end-of-options', args[1] + '^{tree}') : headTree;
  const base = baseTree === headTree ? head : git('commit-tree', baseTree, '-m', 'remote comparison');
  upload(head, [headTree, tree, staged, baseTree], base);
  await remote('run', id, group, args.length ? base : '', head, staged, tree);
  const archive = join(dir, 'results.tar');
  const fd = openSync(archive, 'w', 0o600);
  try {
    execFileSync('ssh', [...options, host, 'cd vibench-remote/logs/' + id + ' && tar -cf - .'], {
      stdio: ['ignore', fd, 'inherit'],
    });
  } finally {
    closeSync(fd);
  }
  execFileSync('tar', ['-xf', archive, '-C', dir]);
  rmSync(archive);
  const result = Number(readFileSync(join(dir, 'exit'), 'utf8'));
  console.log('本机日志和截图', dir);
  try {
    const after = snapshot();
    if (after.tree !== tree || after.head !== head || after.staged !== staged)
      console.warn('代码已变化，这次验证的是 ' + Math.ceil((Date.now() - start) / 60000) + ' 分钟前的代码。');
  } catch {
    console.warn('测试已结束，未能核对当前工作区是否仍与快照一致。');
  }
  return result;
}
process.env.GIT_NO_REPLACE_OBJECTS = '1';
main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    if (interrupted) {
      process.exitCode = 130;
      return;
    }
    console.error('没有测试结果', error.message);
    if (!admin) console.error('本机命令', local);
    process.exitCode = 75;
  });
