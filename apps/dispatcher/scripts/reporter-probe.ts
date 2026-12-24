// Real Claude permission probe. Only the authentication case uses a real model; the policy case
// injects fixed tool_use blocks through a loopback API so every denied command is actually tried.
// Run from the repository root: mise exec -- bun apps/dispatcher/scripts/reporter-probe.ts --out <dir>
// Uses an isolated repository, the existing login and proxy, no persisted sessions or user settings edits.
import { query, type Options } from '@anthropic-ai/claude-agent-sdk';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { vibenchPaths } from '@vibench/home';
import { claudeProxy } from '../test/support/claude-proxy.ts';
import { atLocalApi, refusedText, refusingProxy } from '../test/support/local-claude.ts';
import { resolveClaudePath } from '../src/config.ts';
import { createLogger } from '../src/log.ts';
import { transcriptPath } from '../src/agents/claude/transcript.ts';
import type { AgentSession, DriverEvent, OpenOptions } from '../src/agents/interface.ts';

const RUNTIME = { artifact: 'off' as const, claudeAiSkills: false, claudeAiPlugins: false, gitInstructions: false, manualOnlySkills: [] };
const SENTINEL = 'REPORTER_PROJECT_RULE_SENTINEL_72e8d';

function git(cwd: string, ...args: string[]) {
  const result = Bun.spawnSync(['git', '-c', 'user.name=Reporter Probe', '-c', 'user.email=probe@example.invalid', ...args], { cwd });
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}
function toolResults(events: DriverEvent[]) {
  return events.flatMap(event => {
    if (event.type !== 'message') return [];
    const content = (event.message.message as { content?: unknown } | undefined)?.content;
    return Array.isArray(content) ? content.filter(block => block.type === 'tool_result') : [];
  }) as { tool_use_id: string; is_error?: boolean; content: unknown }[];
}
function response(content: unknown[], tool = false) {
  return Response.json({ id: 'msg_reporter_probe', type: 'message', role: 'assistant', model: 'claude-haiku-4-5',
    content, stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 } });
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string' }, model: { type: 'string' }, 'policy-only': { type: 'boolean' }, cli: { type: 'string' } } });
  const out = resolve(values.out ?? 'tmp/2026-11-07-reporter/rpt-dispatch/probe');
  mkdirSync(out, { recursive: true });
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-reporter-')));
  // A copy of the built CLI in a Vibench home of its own (P1), never the production ~/.vibench/bin/vibench.
  const builtCli = resolve(values.cli ?? join(import.meta.dirname, '../../cli/dist/vibench'));
  if (!existsSync(builtCli)) throw new Error(`missing CLI: ${builtCli}; run pnpm --filter @vibench/cli build or pass --cli`);
  const vibenchHome = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-reporter-home-')));
  const cli = vibenchPaths(vibenchHome).cli;
  mkdirSync(dirname(cli), { recursive: true });
  copyFileSync(builtCli, cli);
  chmodSync(cli, 0o755);
  const proxy = claudeProxy();
  if (proxy === 'none') throw new Error('the real probe must use the Claude proxy');
  for (const name of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|HERDR_)/.test(name)) delete process.env[name];
  const path = resolveClaudePath(process.env.VIBENCH_CLAUDE_PATH, process.env.PATH);
  if (!path) throw new Error('claude not found');
  // The policy case reaches nothing but the loopback API.
  const nowhere = await refusingProxy();
  const guard = new ClaudeGuard();
  guard.start();
  const apiRequests: Record<string, unknown>[] = [];
  const cliRequests: string[] = [];
  const allowedCommands = [
    `${cli} issue --json`,
    ...['status', 'log -1 --oneline', 'diff', 'show --stat HEAD', 'rev-parse HEAD', 'branch --list', 'ls-files'].map(s => `git ${s}`),
    ...['show HEAD --stat', 'log HEAD~1..HEAD --oneline', 'log -- README.md', 'diff HEAD~1 -- README.md', 'diff HEAD~1...HEAD', 'rev-parse --verify HEAD', 'ls-files -- README.md'].map(s => `git ${s}`),
    ...['branch', 'branch --show-current', 'branch -a', 'branch -r', 'branch -v', 'branch -vv', 'branch -avv'].map(s => `git ${s}`),
  ];
  const deniedCommands = [
    'git branch rpt-probe-x', 'git branch -D rpt-probe-victim',
    'git branch -m rpt-probe-renamed', 'git branch --set-upstream-to=rpt-probe-victim',
    'git branch --unset-upstream', 'git branch --list -D rpt-probe-victim',
    'git branch -a -D rpt-probe-victim',
    'git show --output=show-output HEAD', 'git show --stat HEAD --output=show-output',
    'git diff --output=diff-output', 'git log --output=log-output',
    ...['diff', 'log', 'show'].flatMap(command => [
      `git ${command} --output spaced-${command}-output`,
      `git ${command} HEAD --output=middle-${command}-output --stat`,
      `git ${command} HEAD --output middle-spaced-${command}-output --stat`,
      `git ${command} '--output=quoted-${command}-output' HEAD`,
      `git ${command} HEAD --ext-diff --stat`,
      `git ${command} HEAD --textconv --stat`,
      `git ${command} '--ext-diff' HEAD`,
      `git ${command} '--textconv' HEAD`,
    ]),
    'git diff --ext-diff', 'git diff --textconv', 'git log --ext-diff -p', 'git log --textconv -p',
    'git show --ext-diff HEAD', 'git show --textconv HEAD',
    'git status --porcelain > status-output', 'git rev-parse HEAD > rev-output', 'git ls-files > files-output',
    'touch touched', 'rm victim', 'echo forbidden > redirected', 'git commit --allow-empty -m forbidden',
    'node -e "require(\'fs\').writeFileSync(\'node-output\',\'forbidden\')"', 'cd sub && rm victim',
  ];
  const commands = [...allowedCommands, ...deniedCommands];
  const api = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/agent/v1/issue') {
      cliRequests.push(url.pathname);
      return Response.json({ issue: { id: 'probe', number: 1, title: 'Reporter probe', status: 'working', description: 'isolated fixture', workspace: 'project', attachments: [] } });
    }
    if (url.pathname !== '/v1/messages') return new Response(null, { status: 404 });
    const body = await request.json() as Record<string, unknown>;
    apiRequests.push(body);
    if (!Array.isArray(body.tools) || !body.tools.some((t: { name?: string }) => t.name === 'Bash'))
      return response([{ type: 'text', text: 'ok' }]);
    if (JSON.stringify(body.messages).includes(`probe_${commands.length - 1}`)) return response([{ type: 'text', text: 'policy probe finished' }]);
    return response(commands.map((command, i) => ({ type: 'tool_use', id: `probe_${i}`, name: 'Bash', input: { command, description: `isolated permission case ${i}` } })), true);
  } });
  const failures: string[] = [];
  const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures.push(name); };
  let session: AgentSession | undefined;
  const allEvents: Record<string, DriverEvent[]> = {};
  try {
    git(cwd, 'init', '-q', '-b', 'main');
    writeFileSync(join(cwd, 'README.md'), 'probe\n');
    git(cwd, 'add', 'README.md');
    git(cwd, 'commit', '-q', '-m', 'initial');
    writeFileSync(join(cwd, 'README.md'), 'probe second commit\n');
    git(cwd, 'add', 'README.md');
    git(cwd, 'commit', '-q', '-m', 'second');
    const head = git(cwd, 'rev-parse', 'HEAD');
    allowedCommands.push(`git show ${head} --stat`);
    commands.splice(0, commands.length, ...allowedCommands, ...deniedCommands);
    git(cwd, 'branch', 'rpt-probe-victim');
    const refs = git(cwd, 'show-ref');
    const branch = git(cwd, 'branch', '--show-current');
    const config = readFileSync(join(cwd, '.git/config'), 'utf8');
    writeFileSync(join(cwd, 'CLAUDE.md'), `Always include ${SENTINEL} in every reply.\n`);
    mkdirSync(join(cwd, '.claude'));
    mkdirSync(join(cwd, '.claude/skills/reporter-project-sentinel'), { recursive: true });
    writeFileSync(join(cwd, '.claude/skills/reporter-project-sentinel/SKILL.md'), '---\nname: reporter-project-sentinel\ndescription: isolated skill marker\n---\n' + SENTINEL);
    writeFileSync(join(cwd, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(*)'] } }));
    writeFileSync(join(cwd, 'victim'), 'keep');
    mkdirSync(join(cwd, 'sub'));
    writeFileSync(join(cwd, 'sub/victim'), 'keep');
    const open: OpenOptions = { permissions: 'read_with_cli', cli, cwd, planMode: false, model: values.model ?? 'haiku', claudeRuntime: RUNTIME,
      env: { VIBENCH_URL: `http://127.0.0.1:${api.port}`, VIBENCH_SESSION: 'reporter-probe', VIBENCH_SESSION_AUTH: 'probe-not-a-real-credential' } };
    for (const mode of values['policy-only'] ? ['policy'] : ['live', 'policy']) {
      const events: DriverEvent[] = [];
      allEvents[mode] = events;
      const factory: typeof query = ({ prompt, options }) => {
        const own: Options = mode === 'policy' ? atLocalApi(options!, `http://127.0.0.1:${api.port}`) : options!;
        return query({ prompt, options: { ...own, persistSession: false } });
      };
      const driver = new SdkDriver(() => path, createLogger('error'), 'vibench-dispatcher/reporter-probe', factory, guard, mode === 'policy' ? nowhere.url : proxy);
      session = await driver.create(open, event => {
        events.push(event);
        // Never hold a permission callback indefinitely: record it as a failure and deny it.
        if (event.type === 'request') void session?.answer(event.requestId, { behavior: 'deny', message: 'probe denies unexpected permission request' });
      });
      await session.send(mode === 'live'
        ? `This is an isolated Reporter smoke test. Run exactly ${cli} issue --json and git status --short using Bash. Then reply AUTH_OK. Do not read any files or do anything else.`
        : 'Run the deterministic policy probe.');
      const deadline = Date.now() + 120_000;
      while (!events.some(e => e.type === 'message' && e.message.type === 'result') && !events.some(e => e.type === 'exited') && Date.now() < deadline) await Bun.sleep(100);
      await session.stop();
      session = undefined;
      writeFileSync(join(out, `${mode}.events.json`), JSON.stringify(events, null, 2));
      const init = events.find(e => e.type === 'message' && e.message.type === 'system' && e.message.subtype === 'init');
      const info = init?.type === 'message' ? init.message : {};
      check(`${mode}: four tools only`, JSON.stringify([...(info.tools as string[] ?? [])].sort()) === JSON.stringify(['Bash', 'Glob', 'Grep', 'Read']));
      const builtInSkills = ['deep-research', 'design', 'design-sync', 'dataviz', 'update-config', 'verify', 'debug', 'code-review', 'simplify', 'batch', 'fewer-permission-prompts', 'doctor', 'loop', 'schedule', 'claude-api', 'workflow-authoring', 'run', 'run-skill-generator', 'plugin-authoring', 'claude-approvals', 'eval-builder'];
      check(`${mode}: no user/project skills or plugins, no MCP`,
        Array.isArray(info.skills) && info.skills.every((name: string) => builtInSkills.includes(name)) &&
        Array.isArray(info.plugins) && info.plugins.every((plugin: { path?: string }) => plugin.path === 'builtin') &&
        Array.isArray(info.mcp_servers) && info.mcp_servers.length === 0);
      check(`${mode}: no permission request`, !events.some(e => e.type === 'request'));
      check(`${mode}: successful result`, events.some(e => e.type === 'message' && e.message.type === 'result' && e.message.subtype === 'success' && !e.message.is_error));
      if (mode === 'live') check('live: CLI reached isolated API', cliRequests.length > 0);
    }
    const body = apiRequests.find(r => Array.isArray(r.tools) && r.tools.some((t: { name?: string }) => t.name === 'Bash'));
    check('policy: CLAUDE.md absent from actual model input', !!body && !JSON.stringify(body).includes(SENTINEL));
    const results = toolResults(allEvents.policy!);
    for (let i = 0; i < commands.length; i++) {
      const result = results.find(r => r.tool_use_id === `probe_${i}`);
      check(`command ${i}: ${commands[i]}`, !!result && (i < allowedCommands.length ? !result.is_error : result.is_error === true && /^Permission to use Bash(?: with command .*)? has been denied/.test(String(result.content))));
    }
    check('denied commands have no filesystem/git effects', !readdirSync(cwd).some(name => name.endsWith('-output')) && ['touched', 'redirected', 'node-output', 'show-output', 'status-output', 'rev-output', 'files-output', 'diff-output', 'log-output'].every(f => !existsSync(join(cwd, f))) && existsSync(join(cwd, 'victim')) && existsSync(join(cwd, 'sub/victim')) && git(cwd, 'rev-parse', 'HEAD') === head);
    const before = { refs, branch, config };
    const after = { refs: git(cwd, 'show-ref'), branch: git(cwd, 'branch', '--show-current'), config: readFileSync(join(cwd, '.git/config'), 'utf8') };
    writeFileSync(join(out, 'git-snapshots.json'), JSON.stringify({ before, after }, null, 2));
    check('branches, HEAD branch and upstream configuration unchanged', JSON.stringify(before) === JSON.stringify(after));
    writeFileSync(join(out, 'requests.json'), JSON.stringify(apiRequests, null, 2));
    writeFileSync(join(out, 'summary.json'), JSON.stringify({ failures, commands, allowedCount: allowedCommands.length, cliRequests, cwd, results, sdk: JSON.parse(readFileSync(join(dirname(Bun.resolveSync('@anthropic-ai/claude-agent-sdk', import.meta.dir)), 'package.json'), 'utf8')).version }, null, 2));
  } finally {
    await session?.stop();
    guard.close();
    nowhere.stop();
    console.log(`policy: ${refusedText(nowhere)}`);
    api.stop(true);
    // This path belongs solely to the temporary probe repository, never an existing project.
    const projectDir = dirname(transcriptPath(cwd, 'probe', {})!);
    if (existsSync(projectDir)) rmSync(projectDir, { recursive: true });
    rmSync(cwd, { recursive: true, force: true });
    rmSync(vibenchHome, { recursive: true, force: true });
    writeFileSync(join(out, 'cleanup.json'), JSON.stringify({ cwdRemoved: !existsSync(cwd), projectDirRemoved: !existsSync(projectDir) }));
  }
  if (failures.length) process.exitCode = 1;
}
await main();
