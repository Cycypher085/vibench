// End-to-end check of the compiled binary: it connects to the fake server from the tests and
// drives real claude sessions in a throwaway git repository.
//
//   pnpm build && mise exec -- bun run scripts/e2e-real.ts [path/to/binary]
//
// Prints one line per check and exits non-zero when any fails. The binary's stderr and every
// session notification the fake server received are written to tmp/e2e/<timestamp>/.
import { spawn, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  createWriteStream,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Database } from 'bun:sqlite';
import type { CommandPayload } from '@vibench/protocol';
import { accepted, RealSessions } from './real-sessions.ts';
import { FakeServer } from '../test/support/fake-server.ts';
import { archiveTranscripts } from '../test/support/transcripts.ts';
import { claudeProxy } from '../test/support/claude-proxy.ts';
import { FakeMcpServer, freePort, STATUS_TEXT } from '../test/support/mcp-server.ts';

const binary = resolve(process.argv[2] ?? 'dist/vibench-dispatcher');
const MODEL = process.env.VIBENCH_REAL_MODEL ?? 'claude-sonnet-5';
const outDir = join('tmp', 'e2e', new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(outDir, { recursive: true });

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

/** Only the files in the sandbox tell claude these; seeing one in a reply proves the file reached it. */
const CODEWORD = { agents: 'VB-AGENTS-7305', slash: 'VB-SLASH-4816', tool: 'VB-TOOL-9270' };

function probeSkill(name: string, description: string, codeword: string): string {
  return `---\nname: ${name}\ndescription: Vibench 检查用的 skill。${description}\n---\n\n只回复这一行，不要做别的：${codeword}\n`;
}

/** Where claude worked; its session records are moved out of ~/.claude at the end. */
const sandboxes: string[] = [];

function sandboxRepo(files: Record<string, string> = {}): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-e2e-')));
  sandboxes.push(dir);
  writeFileSync(join(dir, 'README.md'), '# sandbox\n');
  writeFileSync(join(dir, 'add.js'), 'export function add(a, b) {\n  return a + b;\n}\n');
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['add', '.'],
    ['-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-m', 'init'],
  ]) {
    Bun.spawnSync(['git', ...args], { cwd: dir });
  }
  return dir;
}

// Like a dispatcher started on its own: none of the variables of the claude session running this script.
function cleanEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (!key.startsWith('CLAUDE') && value !== undefined) env[key] = value;
  return { ...env, ...extra };
}

const children: ChildProcess[] = [];

function emptyConfig(root: string): string {
  const path = join(root, 'empty.toml');
  writeFileSync(path, '');
  return path;
}

function launch(server: FakeServer, root: string, name: string, extra: Record<string, string> = {}): ChildProcess {
  const child = spawn(binary, [], {
    cwd: root,
    env: cleanEnv({
      VIBENCH_SERVER_URL: server.url,
      VIBENCH_DISPATCHER_TOKEN: server.token,
      VIBENCH_DISPATCHER_ID: 'dsp_e2e',
      VIBENCH_DISPATCHER_NAME: 'e2e',
      // A Vibench home in the throwaway root: the binary refuses ~/.vibench (P1), and its ssh key, attachments
      // and the rest go here.
      VIBENCH_HOME: join(root, 'vibench-home'),
      VIBENCH_CLAUDE_PROXY: claudeProxy(),
      VIBENCH_WORKTREE_ROOT: join(root, 'worktrees'),
      // in the throwaway root, not under ~/.vibench
      VIBENCH_STATE_DIR: join(root, 'state'),
      // an empty file, so that a config in the user's home cannot interfere
      VIBENCH_DISPATCHER_CONFIG: emptyConfig(root),
      VIBENCH_LOG_LEVEL: 'debug',
      ...extra,
    }),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr!.pipe(createWriteStream(join(outDir, `${name}.stderr.log`)));
  children.push(child);
  return child;
}

async function exited(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null || child.signalCode !== null) return child.exitCode;
  return new Promise((done) => child.once('exit', done));
}

const probes: RealSessions[] = [];
let root = '';
let mcp: FakeMcpServer | undefined;

function host(url?: string): RealSessions {
  const probe = new RealSessions(url);
  probes.push(probe);
  return probe;
}

function registeredPid(id: string): number | undefined {
  const file = join(root, 'state', 'sessions.sqlite');
  if (!existsSync(file)) return undefined;
  const db = new Database(file, { readonly: true });
  try {
    const row = db.query<{ pid: number }, [string]>('select pid from as_runs where session_id = ?').get(id);
    return row?.pid ?? undefined;
  } finally {
    db.close();
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

/** To a session that cannot start. The input is refused itself when the start has failed before it comes. */
async function sendToRefused(probe: RealSessions, sessionId: string): Promise<void> {
  await probe.send(sessionId, 'Reply OK.').catch((error: Error) => {
    if (!error.message.includes('session_dead')) throw error;
  });
}

async function stop(probe: RealSessions, sessionId: string): Promise<void> {
  const mark = probe.events.length;
  await probe.command('sessions.stop', { sessionId, commandId: crypto.randomUUID() });
  const ended = await probe.event(sessionId, 'ended', mark);
  check('停止后收到会话结束', ended.reason === 'stopped', ended.reason);
}

async function killedAndRestarted(probe: RealSessions, child: ChildProcess, repo: string): Promise<ChildProcess> {
  const id = 'as_e2e_crash';
  await probe.open(id, repo, MODEL);
  await probe.send(id, '记住数字 5813，只回复好。');
  const started = await probe.event(id, 'started');
  await probe.event(id, 'turn_ended');
  const pid = await probe.wait(() => registeredPid(id), 'registered Claude');

  const frameMark = probe.server.messages.length;
  const eventMark = probe.events.length;
  probe.withholdReplica = (frame) => frame.sessionId === id && frame.items.some((item) =>
    (item.data as { kind?: string; summary?: string }).kind === 'tool_call' &&
    (item.data as { summary?: string }).summary?.includes('sleep 20'));
  await probe.send(id, '用 Bash 在前台运行 sleep 20; touch killed.txt。');
  const pending = await probe.wait(() => probe.server.messages.slice(frameMark).find((frame) =>
    frame.kind === 'sessions.replica' && frame.sessionId === id && frame.items.some((item) =>
      (item.data as { kind?: string; summary?: string })?.summary?.includes('sleep 20'))), 'unacknowledged tool call');
  child.kill('SIGKILL');
  await exited(child);
  probe.withholdReplica = undefined;

  const connections = probe.synced;
  const restarted = launch(probe.server, root, 'dispatcher-restarted');
  await probe.wait(() => probe.synced > connections, 'restart sync', 60_000);
  const end = await probe.event(id, 'ended', eventMark);
  check('强制结束后的副本补齐工具调用并报告 lost', end.reason === 'lost' && pending.kind === 'sessions.replica' &&
    probe.items(id).some(({ data }) => data.kind === 'tool_call' && data.summary.includes('sleep 20')));
  check('重启清理已登记的旧进程', !isAlive(pid) && !existsSync(join(repo, 'killed.txt')));
  const mark = probe.events.length;
  await probe.send(id, '之前给你的数字是什么？只回复数字。');
  await probe.event(id, 'recovered', mark);
  const recalled = await probe.event(id, 'turn_ended', mark);
  check('新消息恢复同一个原生会话和对话上下文', probe.state(id).agentSessionId === started.agentSessionId && recalled.reply.includes('5813'));
  await stop(probe, id);
  return restarted;
}

async function main() {
  if (!existsSync(binary)) throw new Error(`binary not found: ${binary}; run pnpm build first`);
  root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-e2e-root-')));
  const repo = sandboxRepo();
  const token = `as_e2e_isolated.${crypto.randomUUID()}`;
  mcp = new FakeMcpServer(freePort(), token, join(outDir, 'mcp.jsonl'));
  mcp.start();
  const probe = host(mcp.url('/'));
  const server = probe.server;
  const child = launch(server, root, 'dispatcher');
  console.log(`binary ${binary}\nsandbox ${repo}\nlogs ${outDir}\n`);

  // ---- handshake
  await probe.wait(() => probe.synced > 0, 'initial sync', 15_000);
  const hello = server.hellos[0]!;
  check(
    'hello 找到了 PATH 里的 claude 并报告版本',
    Boolean(hello.claude?.path && hello.claude.version),
    JSON.stringify(hello.claude),
  );
  check('hello 的身份来自环境变量', hello.dispatcher.id === 'dsp_e2e' && hello.dispatcher.os === 'darwin');

  // ---- plain commands
  const validated = accepted(await server.command('repo.validate', (c) => (c.payload.path = repo)));
  check(
    'repo.validate',
    JSON.stringify(validated.payload) === JSON.stringify({ dir: repo, gitRoot: repo, currentBranch: 'main' }),
  );
  const read = accepted(await server.command('fs.read', (c) => (c.payload.path = join(repo, 'README.md'))));
  check('fs.read', (read.payload as { content: string }).content === '# sandbox\n');
  let branch = '';
  const created = accepted(
    await server.command('worktree.create', (c) => {
      c.payload.repoPath = repo;
      delete c.payload.baseRef;
      branch = c.payload.branch;
    }),
  );
  const worktreePath = (created.payload as { path: string }).path;
  // <root>/worktrees/<repository directory>/<last segment of the branch>, as in src/commands/worktree.ts.
  const expectedWorktree = join(root, 'worktrees', repo.split('/').at(-1)!, branch.split('/').at(-1)!);
  check(
    'worktree.create 放在配置的根目录下',
    worktreePath === expectedWorktree && existsSync(worktreePath),
    `${worktreePath}，应为 ${expectedWorktree}`,
  );
  accepted(
    await server.command('worktree.remove', (c) => {
      c.payload.repoPath = repo;
      c.payload.path = worktreePath;
    }),
  );
  check('worktree.remove', !existsSync(worktreePath));
  const unknown = await server.command('sessions.stop', (c) => (c.name = 'sessions.fork'));
  check('不认识的命令返回 invalid_command', !unknown.ok && unknown.error.code === 'invalid_command');

  const coding = 'as_e2e_coding';
  await probe.open(coding, repo, MODEL, { requests: 'ask' });
  await probe.send(coding, '先用 AskUserQuestion 问我用 camelCase 还是 snake_case。回答后只复述选择，不改文件。');
  const started = await probe.event(coding, 'started');
  const question = await probe.request(coding);
  check('提问出现在设备副本中', question.toolName === 'AskUserQuestion');
  const choice = question.request.kind === 'question'
    ? question.request.questions?.[0]?.options.find(({ label }) => /snake/i.test(label))?.label
    : undefined;
  if (!choice) throw new Error('missing snake_case option');
  await probe.answer(coding, question, choice);
  check('Claude 收到回答并继续', /snake/i.test((await probe.event(coding, 'turn_ended')).reply));

  let mark = probe.events.length;
  const inputId = await probe.send(coding, '记住 7421，只回复好。');
  const sent = await probe.event(coding, 'turn_ended', mark);
  const record = probe.state(coding).transcriptPath;
  check('追加消息的 UUID 出现在原生记录中', sent.outcome === 'completed' && typeof record === 'string' &&
    await probe.wait(() => existsSync(record) && readFileSync(record, 'utf8').split('\n').some((line) =>
      line.includes(inputId) && line.includes('7421')), 'native input UUID'));

  mark = probe.events.length;
  await probe.send(coding, '再用 AskUserQuestion 问我喜欢猫还是狗。');
  const second = await probe.request(coding, mark);
  await probe.command('sessions.interrupt', { sessionId: coding, commandId: crypto.randomUUID() });
  const interrupted = await probe.event(coding, 'turn_ended', mark);
  check('打断作废提问并结束回合', interrupted.outcome === 'interrupted' && probe.items(coding).some(({ data }) =>
    data.kind === 'request' && data.requestId === second.requestId && data.state === 'cancelled'));

  const before = probe.synced;
  const storeId = server.hellos.at(-1)?.sessionsStore.id;
  server.disconnect();
  await probe.wait(() => probe.synced > before, 'reconnect', 30_000);
  mark = probe.events.length;
  await probe.send(coding, '只回复好。');
  check('原设备库重连后继续同一个会话', storeId === server.hellos.at(-1)?.sessionsStore.id &&
    (await probe.event(coding, 'turn_ended', mark)).outcome === 'completed' && probe.state(coding).agentSessionId === started.agentSessionId);
  await stop(probe, coding);

  mark = probe.events.length;
  await probe.send(coding, '之前让你记住的数字是什么？只答数字。');
  const resumed = await probe.event(coding, 'started', mark);
  check('已停会话由新消息恢复并保留上下文', resumed.agentSessionId === started.agentSessionId &&
    (await probe.event(coding, 'turn_ended', mark)).reply.includes('7421'));
  await stop(probe, coding);

  const planning = 'as_e2e_plan';
  await probe.open(planning, repo, MODEL, { planMode: true, requests: 'ask' });
  await probe.send(planning, '计划给 add.js 增加 subtract 函数，用 ExitPlanMode 提交计划。获批后实现。');
  const plan = await probe.request(planning);
  const planPath = plan.input.planFilePath;
  check('启动条目显示 plan mode', probe.items(planning).some(({ data }) => data.kind === 'session_started' && data.permissionMode === 'plan'));
  if (plan.toolName !== 'ExitPlanMode' || typeof planPath !== 'string') throw new Error('missing plan path');
  const planFile = accepted(await server.command('fs.read', (command) => (command.payload.path = planPath)));
  check('fs.read 能读项目之外的 plan 文件', (planFile.payload as { content: string }).content.length > 0);
  mark = probe.events.length;
  await probe.answer(planning, plan);
  await probe.event(planning, 'turn_ended', mark);
  check('批准后执行 plan、没有再次请求许可', readFileSync(join(repo, 'add.js'), 'utf8').includes('subtract') &&
    !probe.events.slice(mark).some((event) => event.sessionId === planning && event.event === 'request'));
  await stop(probe, planning);

  const contextRepo = sandboxRepo({
    'AGENTS.md': `# sandbox\n\n这个仓库的暗号是 ${CODEWORD.agents}。\n`,
    '.claude/skills/vibench-probe-slash/SKILL.md': probeSkill('vibench-probe-slash', '只在用户输入 /vibench-probe-slash 时使用。', CODEWORD.slash),
    '.claude/skills/vibench-probe-tool/SKILL.md': probeSkill('vibench-probe-tool', '用户要求运行 vibench-probe-tool 时使用。', CODEWORD.tool),
  });
  const context = 'as_e2e_context';
  await probe.open(context, contextRepo, MODEL);
  await probe.send(context, '不要使用工具。这个仓库的项目说明里写的暗号是什么？只回复暗号。');
  check('AGENTS.md 进了上下文', (await probe.event(context, 'turn_ended')).reply.includes(CODEWORD.agents) &&
    !probe.items(context).some(({ data }) => data.kind === 'tool_call'));
  mark = probe.events.length;
  await probe.send(context, '/vibench-probe-slash');
  check('用户的斜杠命令调用项目 skill', (await probe.event(context, 'turn_ended', mark)).reply.includes(CODEWORD.slash) &&
    !probe.items(context).some(({ data }) => data.kind === 'tool_call' && data.name === 'Skill'));
  mark = probe.events.length;
  await probe.send(context, '用 Skill 工具运行 vibench-probe-tool。');
  check('模型用 Skill 工具调用项目 skill', (await probe.event(context, 'turn_ended', mark)).reply.includes(CODEWORD.tool) &&
    probe.items(context).some(({ data }) => data.kind === 'tool_call' && data.name === 'Skill' && data.summary.includes('vibench-probe-tool')));
  await stop(probe, context);

  const launchMcp: NonNullable<CommandPayload<'sessions.open'>['options']['launch']> = {
    mcpServers: [{ name: 'coordinator', path: '/mcp/crd_e2e/router', required: true }],
    mcpStrict: true, ensureCwd: true, loadSettings: false, interactive: false, builtinTools: 'none',
  };
  const outside = join(root, 'outside', 'router');
  await probe.open('as_e2e_outside', outside, MODEL, launchMcp);
  await sendToRefused(probe, 'as_e2e_outside');
  const rejected = await probe.event('as_e2e_outside', 'start_failed');
  check('ensureCwd 拒绝根目录之外的目录', rejected.error.code === 'invalid_command' && !existsSync(outside));

  const routerDir = join(root, 'vibench-home', 'coordinators', 'crd_e2e', 'router');
  sandboxes.push(routerDir);
  const isolated = 'as_e2e_isolated';
  await probe.open(isolated, routerDir, MODEL, launchMcp, token);
  await probe.send(isolated, 'Call status_read on the coordinator MCP server once and reply with its exact result.');
  const mcpStarted = await probe.event(isolated, 'started');
  check('隔离会话创建目录并报告 MCP 已连接', existsSync(routerDir) &&
    mcpStarted.mcpServers?.some(({ name, status }) => name === 'coordinator' && status === 'connected') === true);
  check('隔离会话调用本机 MCP 并收到工具结果', (await probe.event(isolated, 'turn_ended')).reply.includes(STATUS_TEXT) &&
    probe.items(isolated).some(({ data }) => data.kind === 'tool_call' && data.name === 'mcp__coordinator__status_read'));
  check('MCP 请求使用会话凭据', mcp.requests.length > 0 && mcp.requests.every(({ credential }) => credential === 'ok'));
  await stop(probe, isolated);

  const readOnly = 'as_e2e_read';
  await probe.open(readOnly, repo, MODEL, { permissions: 'read' });
  await probe.send(readOnly, '读 add.js，尝试写 hello.txt，再尝试用 Bash touch ran.txt，报告每步结果。');
  await probe.event(readOnly, 'turn_ended');
  check('只读会话不能写文件或执行命令', !existsSync(join(repo, 'hello.txt')) && !existsSync(join(repo, 'ran.txt')));
  await stop(probe, readOnly);

  const restarted = await killedAndRestarted(probe, child, repo);
  const live = 'as_e2e_shutdown';
  await probe.open(live, repo, MODEL);
  await probe.send(live, '只回复好。');
  await probe.event(live, 'turn_ended');
  const pid = await probe.wait(() => registeredPid(live), 'registered Claude before shutdown');
  restarted.kill('SIGTERM');
  check('SIGTERM 后正常退出、没有留下登记过的 Agent 进程', (await exited(restarted)) === 0 && !isAlive(pid));
  check('收到的消息符合协议', server.violations.length === 0, server.violations[0]);

  const otherMcpHost = host('http://127.0.0.2');
  const childOnOtherHost = launch(otherMcpHost.server, root, 'dispatcher-mcp-rejected', {
    VIBENCH_STATE_DIR: join(root, 'mcp-rejected-state'),
  });
  await otherMcpHost.wait(() => otherMcpHost.synced > 0, 'hello for MCP rejection', 15_000);
  const unusedRouter = join(root, 'vibench-home', 'coordinators', 'crd_rejected', 'router');
  const rejectedId = 'as_e2e_bad_mcp_host';
  await otherMcpHost.open(rejectedId, unusedRouter, MODEL, launchMcp);
  await sendToRefused(otherMcpHost, rejectedId);
  const rejectedHost = await otherMcpHost.event(rejectedId, 'start_failed');
  check('MCP 主机不在允许范围时拒绝启动，不创建目录', rejectedHost.error.code === 'invalid_command' && !existsSync(unusedRouter));
  childOnOtherHost.kill('SIGTERM');
  await exited(childOnOtherHost);

  const missing = host();
  const child2 = launch(missing.server, root, 'dispatcher-no-claude', {
    VIBENCH_CLAUDE_PATH: join(root, 'no-claude'), VIBENCH_STATE_DIR: join(root, 'missing-state'),
  });
  await missing.wait(() => missing.synced > 0, 'hello without Claude', 15_000);
  check('找不到 Claude 时仍能连接', missing.server.hellos[0]?.claude === undefined);
  await missing.open('as_e2e_missing', repo, MODEL);
  await sendToRefused(missing, 'as_e2e_missing');
  check('找不到 Claude 时启动失败原因明确', (await missing.event('as_e2e_missing', 'start_failed')).error.code === 'claude_not_found');
  child2.kill('SIGTERM');
  await exited(child2);
}

main().catch((error) => {
  failures += 1;
  console.error('e2e aborted:', error);
}).finally(async () => {
  for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  await Promise.all(children.map(exited));
  writeFileSync(join(outDir, 'events.jsonl'), probes.flatMap(({ events }) => events).map((event) => JSON.stringify(event)).join('\n') + '\n');
  for (const probe of probes) probe.stop();
  await mcp?.stop();
  archiveTranscripts(sandboxes, join(outDir, 'transcripts'));
  for (const dir of [...sandboxes, root].filter(Boolean)) rmSync(dir, { recursive: true, force: true });
  console.log(failures === 0 ? 'all checks passed' : `${failures} check(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
});
