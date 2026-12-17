// The entry guard (P1, plan D4): a Dispatcher resolves its Vibench home from VIBENCH_HOME and refuses the
// production home ~/.vibench unless it is an installed service. Default deny: a dev or test process that
// forgets VIBENCH_HOME stops at once instead of writing into the production home.
import { afterAll, describe, expect, it } from 'bun:test';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { productionHome } from '@vibench/home';
import { runtimeHome } from '../src/home.ts';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-home-')));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A fake HOME whose ~/.vibench stands in for the production home (injected, the real one is not touched). */
const osHome = join(dir, 'user');
const production = join(osHome, '.vibench');
mkdirSync(production, { recursive: true });
/** Running from source: the executable is bun itself. */
const bun = process.execPath;

function binaryAt(path: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'binary', { mode: 0o700 });
  return path;
}

describe('runtimeHome', () => {
  it('不设 VIBENCH_HOME 时是 <HOME>/.vibench；它是正式目录，没有许可就抛错并说明怎么办', () => {
    expect(() => runtimeHome({}, osHome, bun, production)).toThrow(
      /refusing to use .* as the Vibench home.*VIBENCH_HOME/s,
    );
  });

  it('VIBENCH_HOME 指向正式目录、写成 ~/ 、经过符号链接或指向它下面的目录，都拦住', () => {
    const link = join(dir, 'link-to-production');
    symlinkSync(production, link);
    for (const value of [production, '~/.vibench', `${production}/`, link, join(production, 'sub')])
      expect(() => runtimeHome({ VIBENCH_HOME: value }, osHome, bun, production)).toThrow(/refusing/);
  });

  it('别的目录放行，返回解析出的根目录', () => {
    expect(runtimeHome({ VIBENCH_HOME: join(dir, 'vh') }, osHome, bun, production)).toBe(join(dir, 'vh'));
    expect(runtimeHome({ VIBENCH_HOME: '~/.vibench.dev' }, osHome, bun, production)).toBe(join(osHome, '.vibench.dev'));
  });

  it('相对路径的 VIBENCH_HOME 报错', () => {
    expect(() => runtimeHome({ VIBENCH_HOME: '.vibench' }, osHome, bun, production)).toThrow(/absolute/);
  });

  it('额外环境变量不能许可源码使用正式目录', () => {
    const legacyFlag = ['VIBENCH', 'INSTALLED'].join('_');
    expect(() => runtimeHome({ [legacyFlag]: '1' }, osHome, bun, production)).toThrow(/refusing/);
  });

  it('二进制就是 <根目录>/bin/vibench-dispatcher 时放行：老的 launchd 服务（Orbit）自动升级后照常启动', () => {
    const installed = binaryAt(join(production, 'bin', 'vibench-dispatcher'));
    expect(runtimeHome({}, osHome, installed, production)).toBe(production);
  });

  it('根目录或二进制的路径经过符号链接，按真实路径比较照样认出是同一个文件', () => {
    const realRoot = join(dir, 'real-root');
    const installed = binaryAt(join(realRoot, 'bin', 'vibench-dispatcher'));
    const linkedRoot = join(dir, 'linked-root');
    symlinkSync(realRoot, linkedRoot);
    const linkedBinary = join(dir, 'vibench-dispatcher-link');
    symlinkSync(installed, linkedBinary);
    // realRoot stands in for the production home here.
    expect(runtimeHome({ VIBENCH_HOME: linkedRoot }, osHome, installed, realRoot)).toBe(linkedRoot);
    expect(runtimeHome({ VIBENCH_HOME: realRoot }, osHome, linkedBinary, realRoot)).toBe(realRoot);
  });

  it('别处的二进制（dist/、e2e 的副本）和源码运行都不算已安装', () => {
    binaryAt(join(production, 'bin', 'vibench-dispatcher'));
    const dist = binaryAt(join(dir, 'dist', 'vibench-dispatcher'));
    const copy = join(dir, 'copy', 'vibench-dispatcher');
    mkdirSync(dirname(copy));
    copyFileSync(join(production, 'bin', 'vibench-dispatcher'), copy);
    for (const executable of [dist, copy, bun])
      expect(() => runtimeHome({}, osHome, executable, production)).toThrow(/refusing/);
  });

  it('真实的正式目录（只读比较）：HOME 是真实家目录而不设 VIBENCH_HOME，或 VIBENCH_HOME 指向它，都拦住', () => {
    const real = productionHome();
    expect(() => runtimeHome({}, dirname(real), bun)).toThrow(/refusing/);
    expect(() => runtimeHome({ VIBENCH_HOME: real }, osHome, bun)).toThrow(/refusing/);
  });
});

describe('入口 main.ts 的守卫（进程级）', () => {
  const main = join(import.meta.dirname, '..', 'src', 'main.ts');
  // An empty explicit config: even if the guard failed, the process could not read the real config or connect.
  const emptyConfig = join(dir, 'empty.toml');
  writeFileSync(emptyConfig, '');

  async function run(args: string[], env: Record<string, string>) {
    const proc = Bun.spawn([process.execPath, main, ...args], {
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', VIBENCH_DISPATCHER_CONFIG: emptyConfig, ...env },
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 20_000,
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { code, stdout, stderr };
  }

  it('指向真实 ~/.vibench 或不设 VIBENCH_HOME：在写任何东西之前以 1 退出，标准错误有说明；~/.vibench 不变', async () => {
    const real = productionHome();
    const realHome = dirname(real);
    const before = existsSync(real) ? statSync(real).mtimeMs : undefined;
    const [explicit, unset, pairing, temporary, version] = await Promise.all([
      run([], { HOME: realHome, VIBENCH_HOME: real }),
      run([], { HOME: realHome }),
      run(['pair', '--server', 'http://127.0.0.1:9', '--code', 'GUARD-TEST'], { HOME: realHome }),
      run([], { HOME: realHome, VIBENCH_HOME: join(dir, 'temporary-home') }),
      run(['--version'], { HOME: realHome }),
    ]);
    for (const refused of [explicit, unset, pairing]) {
      expect(refused.code).toBe(1);
      expect(refused.stderr).toMatch(
        /ERROR refusing to use .* as the Vibench home: it is the production home .*Set VIBENCH_HOME/,
      );
      expect(refused.stdout).toBe('');
    }
    // A temporary home passes the guard; this one then stops at the empty config.
    expect(temporary.code).toBe(1);
    expect(temporary.stderr).toContain('missing config: set server_url');
    expect(temporary.stderr).not.toContain('refusing');
    // --help and --version come before the guard.
    expect(version.code).toBe(0);
    expect(existsSync(real) ? statSync(real).mtimeMs : undefined).toBe(before);
  }, 30_000);
});
