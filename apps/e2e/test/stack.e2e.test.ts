import { VERSION_HEADERS } from '../src/version.ts';
// The command that starts the walkthrough stack (scripts/stack.ts), used the way a person or an
// agent uses it: through its command line only. Requires VIBENCH_E2E=1 and no Claude skip switch:
// it builds the dispatcher and starts the real server, the dispatcher and Vite. One short claude
// turn checks check-transcripts; the not-logged-in claude costs nothing.
import { type ChildProcess, execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api } from '../src/api.ts';
import { MODEL } from '../src/dispatcher.ts';
import { isAlive, processesUnder } from '../src/processes.ts';
import { E2E_DIR } from '../src/run.ts';
import { STACK_DEVICE, type StackState } from '../src/stack.ts';
import { DEFAULT_CLAUDE_DIR, projectDirName } from '../src/transcript.ts';
import { waitFor } from '../src/wait.ts';
import { e2eSelection } from '../src/selection.ts';

const ENABLED = e2eSelection().claude;
const MINUTE = 60_000;
const SCRIPT = resolve(import.meta.dirname, '..', 'scripts', 'stack.ts');
/** Kept like the logs of the scenarios. */
const LOGS = join(E2E_DIR, 'tmp', 'stack-test');

interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

/** The stack command with its own state file, so that it never meets a stack the user is running. */
class StackCli {
  private made: string | undefined;

  /**
   * The state file and what the checks write. Made on first use: the suites are collected even when
   * they are skipped, and a directory made then would never be removed.
   */
  get dir(): string {
    this.made ??= mkdtempSync(join(tmpdir(), 'vibench-stack-test-'));
    return this.made;
  }

  get env(): NodeJS.ProcessEnv {
    return { ...process.env, VIBENCH_STACK_STATE: join(this.dir, 'stack.json') };
  }

  up?: ChildProcess;
  upOutput = '';
  upExit?: Promise<number | null>;

  start(...args: string[]): void {
    this.up = spawn(process.execPath, [SCRIPT, 'up', '--logs', LOGS, ...args], {
      env: this.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [this.up.stdout!, this.up.stderr!]) stream.on('data', (chunk) => (this.upOutput += chunk));
    const up = this.up;
    this.upExit = new Promise((done) => up.once('exit', (code) => done(code)));
  }

  run(...args: string[]): Promise<Result> {
    return new Promise((done) =>
      execFile(process.execPath, [SCRIPT, ...args], { env: this.env, encoding: 'utf8' }, (error, stdout, stderr) =>
        done({ code: error ? Number(error.code ?? 1) : 0, stdout, stderr }),
      ),
    );
  }

  async state(): Promise<StackState> {
    const result = await this.run('status', '--json');
    if (result.code !== 0) throw new Error(`status failed: ${result.stderr}${result.stdout}`);
    return JSON.parse(result.stdout) as StackState;
  }
}

async function loggedIn(state: StackState): Promise<Api> {
  const api = new Api(state.serverUrl!, state.root);
  await api.login(state.username!, state.password!);
  return api;
}

describe.skipIf(!ENABLED)('验证环境的命令（pnpm stack）', () => {
  const cli = new StackCli();
  let state: StackState;
  let api: Api;

  beforeAll(async () => {
    cli.start('--user', 'walker');
    state = await cli.state();
    api = await loggedIn(state);
  }, 3 * MINUTE);

  afterAll(async () => {
    if (cli.up && isAlive(cli.up.pid!)) await cli.run('down');
    rmSync(cli.dir, { recursive: true, force: true });
  });

  it('up：就绪后打印 Web 的地址、用户名和密码；用户名可以指定，模型默认与 pnpm e2e 相同', async () => {
    await waitFor('the ready message', () => cli.upOutput.includes('结束：pnpm stack down'));
    expect(cli.upOutput).toContain(state.webUrl);
    expect(cli.upOutput).toContain(state.password);
    expect(state.username).toBe('walker');
    expect(state.model).toBe(MODEL);
    expect(state.logDir.startsWith(LOGS)).toBe(true);

    // The web is served, and its /api reaches this server with this user.
    expect((await fetch(state.webUrl!)).status).toBe(200);
    const login = await fetch(`${state.webUrl}/api/auth/login`, {
      method: 'POST',
      headers: { ...VERSION_HEADERS, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'walker', password: state.password }),
    });
    expect(login.status).toBe(200);
    expect((await api.device(STACK_DEVICE))?.online).toBe(true);
  });

  it('up：命令行编译到临时目录的 vibench-home/bin/vibench，Server 下载接口发的就是这一份，status 打印它的路径', async () => {
    expect(state.vibenchHome).toBe(join(state.root, 'vibench-home'));
    expect(state.cli).toBe(join(state.root, 'vibench-home', 'bin', 'vibench'));
    const download = await fetch(`${state.serverUrl}/cli/download/darwin-arm64`);
    expect(download.status).toBe(200);
    const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
    expect(sha256(Buffer.from(await download.arrayBuffer()))).toBe(sha256(readFileSync(state.cli!)));
    const { version } = JSON.parse(readFileSync(resolve(E2E_DIR, '..', 'cli', 'package.json'), 'utf8'));
    expect(download.headers.get('x-vibench-cli-version')).toBe(version);
    // The binary is the version the server announces: an agent running it is not told to upgrade.
    expect(spawnSync(state.cli!, ['--version'], { encoding: 'utf8' }).stdout.trim()).toBe(version);
    expect((await cli.run('status')).stdout).toContain(`命令行     ${state.cli}`);
  });

  it('up：同一个 checkout 里已经有环境在运行时拒绝再启动一个', async () => {
    const second = spawnSync(process.execPath, [SCRIPT, 'up'], { env: cli.env, encoding: 'utf8' });
    expect(second.status).toBe(1);
    expect(second.stderr).toContain('pnpm stack down');
  });

  it('new-repo 新建一个在 main 分支上的 git 仓库，new-dir 新建一个不是仓库的目录，名字不能重复', async () => {
    const repo = (await cli.run('new-repo', 'demo')).stdout.trim();
    expect(repo.startsWith(state.root)).toBe(true);
    expect(spawnSync('git', ['-C', repo, 'branch', '--show-current'], { encoding: 'utf8' }).stdout.trim()).toBe('main');
    expect((await cli.run('new-repo', 'demo')).code).toBe(1);

    const dir = (await cli.run('new-dir', 'plain')).stdout.trim();
    expect(existsSync(dir)).toBe(true);
    const git = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
    expect(git.status).not.toBe(0);
    expect(git.stderr).toContain('not a git repository');
  });

  it(
    'dispatcher stop / kill / start / restart：设备随之离线、在线；--logged-out 时 claude 未登录',
    async () => {
      const stopped = await cli.run('dispatcher', 'stop');
      expect(stopped.stdout).toMatch(/SIGTERM.*退出码 0.*设备已离线/);
      expect((await api.device(STACK_DEVICE))?.online).toBe(false);
      expect((await cli.run('dispatcher', 'stop')).stdout).toContain('本来就没有在运行');

      expect((await cli.run('dispatcher', 'start')).code).toBe(0);
      expect((await api.device(STACK_DEVICE))?.online).toBe(true);
      expect((await cli.run('dispatcher', 'start')).code).toBe(1);

      expect((await cli.run('dispatcher', 'kill')).stdout).toMatch(/SIGKILL.*被 SIGKILL 结束/);
      expect((await api.device(STACK_DEVICE))?.online).toBe(false);

      expect((await cli.run('dispatcher', 'start', '--logged-out')).code).toBe(0);
      expect((await cli.state()).dispatcher).toMatchObject({ mode: 'logged-out', running: true });
      const repo = (await cli.run('new-repo', 'noauth')).stdout.trim();
      const project = await api.addProject(repo);
      const { issue, startError } = await api.createIssue(project.id, {
        title: '未登录',
        description: '只回复一个字：好',
        start: true,
      });
      expect(startError).toMatchObject({ code: 'agent_not_authenticated' });
      expect(issue).toMatchObject({ status: 'draft', session: null, sessions: [] });

      expect((await cli.run('dispatcher', 'restart')).stdout).toMatch(/已停止[\s\S]*已启动/);
      expect((await cli.state()).dispatcher).toMatchObject({ mode: 'normal', running: true });
      expect((await api.device(STACK_DEVICE))?.online).toBe(true);
    },
    3 * MINUTE,
  );

  it('server pause 让 Server 不再回应但连接不断，resume 或到时自动恢复', async () => {
    const answers = () =>
      fetch(`${state.serverUrl}/api/devices`, {
        headers: { ...VERSION_HEADERS, cookie: api.cookie },
        signal: AbortSignal.timeout(1500),
      }).then(
        (response) => response.ok,
        () => false,
      );
    expect((await cli.run('server', 'pause')).code).toBe(0);
    expect(await answers()).toBe(false);
    expect((await cli.state()).server?.paused).toBe(true);
    expect((await cli.run('server', 'resume')).code).toBe(0);
    expect(await answers()).toBe(true);

    expect((await cli.run('server', 'pause', '2')).code).toBe(0);
    expect(await answers()).toBe(false);
    await waitFor('the server to resume by itself', answers, { timeoutMs: 10_000 });
    expect((await api.device(STACK_DEVICE))?.online).toBe(true);
  });

  it(
    'server kill 强制结束 Server，Dispatcher 照常运行；server start 在同一个地址上用同一个数据库再启动，Dispatcher 自己重新连上',
    async () => {
      const dispatcherPid = (await cli.state()).dispatcher!.pid;
      // Something in the database that has to be there again afterwards.
      await api.addProject((await cli.run('new-repo', 'kept')).stdout.trim());
      const projects = await api.projects();

      expect((await cli.run('server', 'kill')).stdout).toMatch(/SIGKILL.*Dispatcher 和 claude 照常运行/);
      const down = await cli.state();
      expect(down.server).toMatchObject({ pid: state.server!.pid, running: false });
      expect(down.dispatcher).toMatchObject({ pid: dispatcherPid, running: true });
      expect(isAlive(state.server!.pid)).toBe(false);
      expect((await cli.run('status')).stdout).toMatch(/Server .*已停止/);
      const refused = await fetch(`${state.serverUrl}/api/devices`, { headers: { ...VERSION_HEADERS, cookie: api.cookie } }).then(
        () => false,
        () => true,
      );
      expect(refused).toBe(true);
      expect((await cli.run('server', 'kill')).stdout).toContain('本来就没有在运行');
      expect((await cli.run('server', 'pause')).code).toBe(1);

      const started = await cli.run('server', 'start');
      expect(started.code).toBe(0);
      expect(started.stdout).toMatch(/Server 已启动.*Dispatcher 在启动后 [\d.]+ 秒重新在线/);
      const up = await cli.state();
      expect(up.serverUrl).toBe(state.serverUrl);
      expect(up.server).toMatchObject({ running: true, paused: false });
      expect(up.server!.pid).not.toBe(state.server!.pid);
      expect(up.dispatcher).toMatchObject({ pid: dispatcherPid, running: true });
      // The same database: the login from before the kill still holds and the data is there.
      expect(await api.projects()).toEqual(projects);
      expect((await api.device(STACK_DEVICE))?.online).toBe(true);
      // The web reaches the new process through the same relay.
      expect((await fetch(`${state.webUrl}/api/devices`, { headers: { ...VERSION_HEADERS, cookie: api.cookie } })).ok).toBe(true);
      expect((await cli.run('server', 'start')).code).toBe(1);
    },
    2 * MINUTE,
  );

  it('tunnel pause 只让 Web 到 Server 的连接不通：请求挂着不断，Server 和 Dispatcher 照常；恢复后挂着的请求完成', async () => {
    const viaWeb = (timeoutMs?: number) =>
      fetch(`${state.webUrl}/api/devices`, {
        headers: { ...VERSION_HEADERS, cookie: api.cookie },
        signal: timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs),
      }).then(
        (response) => response.ok,
        () => false,
      );
    expect(await viaWeb(5000)).toBe(true);

    expect((await cli.run('tunnel', 'pause')).code).toBe(0);
    expect((await cli.state()).tunnel?.paused).toBe(true);
    expect(await viaWeb(1500)).toBe(false);
    const held = viaWeb();
    // The server itself answers, and the dispatcher's own connection is untouched.
    expect((await api.device(STACK_DEVICE))?.online).toBe(true);
    expect((await cli.run('tunnel', 'resume')).code).toBe(0);
    expect(await held).toBe(true);
    expect(await viaWeb(5000)).toBe(true);

    expect((await cli.run('tunnel', 'pause', '2')).code).toBe(0);
    expect(await viaWeb(1000)).toBe(false);
    await waitFor('the tunnel to resume by itself', () => viaWeb(1000), { timeoutMs: 10_000 });
    expect((await cli.state()).tunnel?.paused).toBe(false);
  });

  it(
    'check-transcripts：claude 收到的第一条消息与给定的文本逐字相同时通过，不同时不通过',
    async () => {
      const missingAgent = await cli.run('check-transcripts');
      expect(missingAgent.code).not.toBe(0);
      expect(missingAgent.stderr).toMatch(/claude.*codex/);
      const repo = (await cli.run('new-repo', 'check')).stdout.trim();
      const project = await api.addProject(repo);
      const description = '  这是验证环境的检查。\n只回复一个字：好  ';
      const { issue } = await api.createIssue(project.id, {
        title: '核对',
        description,
        extraRequirements: '回复只有一个字',
        start: true,
      });
      await api.waitForTurnEnd(issue.session!.id);
      const preview = await api.preview(issue.id);

      // What agent-browser eval prints: the page's text as a JSON string.
      const shown = join(cli.dir, 'preview.json');
      writeFileSync(shown, JSON.stringify(preview));
      const passed = await cli.run('check-transcripts', '--agent', 'claude', '--issue', '核对', '--expect', shown);
      expect(passed.stdout).toContain('全部通过');
      expect(passed.code).toBe(0);

      const wrong = join(cli.dir, 'wrong.txt');
      writeFileSync(wrong, preview.trim());
      const failed = await cli.run('check-transcripts', '--agent', 'claude', '--issue', '核对', '--expect', wrong);
      expect(failed.code).toBe(1);
      expect(failed.stdout).toContain('FAIL');

      // The unauthenticated draft never started; it must not invent a native transcript.
      const all = await cli.run('check-transcripts', '--agent', 'claude');
      expect(all.stdout).toContain('== 未登录');
      expect(all.stdout).toMatch(/== 未登录[^\n]*\n\s*没有启动过/);
      expect(all.stdout).not.toContain('Not logged in');
      const noauth = (await api.projects()).find((project) => project.path.endsWith('/noauth'))!;
      expect((await api.issuesOf(noauth.id))[0]!.sessions).toEqual([]);
      expect(all.stdout).toContain('全部通过');
      expect(all.code).toBe(0);
      expect(readdirSync(state.logDir).some((name) => name.startsWith('check-transcripts-'))).toBe(true);
    },
    3 * MINUTE,
  );

  it('down：停掉所有进程，归档数据库和 claude 的会话记录，删除临时目录', async () => {
    const down = await cli.run('down');
    expect(down.code).toBe(0);
    expect(down.stdout).toContain('没有残留的进程');
    expect(await cli.upExit).toBe(0);

    expect(existsSync(state.root)).toBe(false);
    expect(processesUnder(state.root)).toEqual([]);
    expect((await cli.run('status')).code).toBe(1);
    // claude's records left ~/.claude/projects for the log directory.
    const name = projectDirName(state.root);
    expect(readdirSync(join(DEFAULT_CLAUDE_DIR, 'projects')).filter((dir) => dir.startsWith(name))).toEqual([]);
    expect(readdirSync(join(state.logDir, 'transcripts')).length).toBeGreaterThan(0);
    for (const kept of ['server.sqlite', 'stack.log', 'cleanup.json', 'claude-noauth']) {
      expect(existsSync(join(state.logDir, kept)), kept).toBe(true);
    }
    expect(JSON.parse(readFileSync(join(state.logDir, 'cleanup.json'), 'utf8'))).toMatchObject({ remaining: [] });
  });
});

describe.skipIf(!ENABLED)('验证环境的命令：环境的进程被强制结束', () => {
  it(
    '守护进程停掉它启动的所有进程并删除临时目录，status 不再认为有环境在运行',
    async () => {
      const cli = new StackCli();
      cli.start();
      const state = await cli.state();
      process.kill(state.pid, 'SIGKILL');

      await waitFor('the guardian to remove the run directory', () => !existsSync(state.root), { timeoutMs: 30_000 });
      expect(processesUnder(state.root)).toEqual([]);
      for (const pid of [state.server!.pid, state.dispatcher!.pid, state.vite!.pid])
        expect(isAlive(pid), String(pid)).toBe(false);
      const status = await cli.run('status');
      expect(status.code).toBe(1);
      expect(status.stderr).toContain('没有正在运行的环境');
      expect(existsSync(join(state.logDir, 'server.sqlite'))).toBe(true);
      rmSync(cli.dir, { recursive: true, force: true });
    },
    3 * MINUTE,
  );
});
