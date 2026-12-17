// What does claude actually get when the dispatcher starts it with a given Claude runtime
// (kb/plans/2026-11-03-claude-runtime-settings.md)? Each case opens a real claude session through
// SdkDriver with the case's runtime as session.start carries it (the driver translates it with
// claudeRuntimeOptions), the same SDK options the dispatcher uses, with ANTHROPIC_BASE_URL pointed at a local
// fake API. The fake API keeps the requests and answers 400, so no model runs and no usage is
// spent. From the main request it counts the Artifact tools, the skills by source, the manual-only
// names still listed, the git instructions and the git snapshot, and it keeps the tools and skills
// of `system/init`. The `invoke-*` cases send `/<skill>` instead of a prompt: claude loads the
// skill itself, so its body is in the request and is saved to cases/<name>.skill.md for reading.
//
//   mise exec -- bun run scripts/claude-runtime-probe.ts [--case <name>]... [--out <dir>] [--model <id>] [--trace] [--dump]
//
// Rerun it after upgrading Claude Code or the Agent SDK: each case has an expectation, a case that
// misses it is FAIL and the exit code is 1. `baseline` and `inherited-baseline` only report.
// --model starts the sessions with that model (the user's default otherwise); --trace prints every
// driver event and every request the fake API gets; --dump also writes each main request's body
// (system prompt, messages, tools; no headers) to cases/<name>.request.json.
//
// Safety (kb/docs/claude-safety.md): ~/.halt.claude stops it like any dispatcher session (the
// driver's ClaudeGuard), and claude's traffic goes through a proxy (VIBENCH_CLAUDE_PROXY, else the dev
// Dispatcher's claude_proxy, see test/support/claude-proxy.ts; `none` is refused). Only 127.0.0.1 and localhost bypass it,
// to reach the fake API (see probeOnly). The requests carry claude's login: the fake API keeps the
// bodies in memory only and no headers but the user-agent. Writes into <out> (default
// tmp/claude-runtime-probe/<timestamp>/): table.md, summary.json and cases/<name>.json with the
// names it counted.
//
// The probe leaves nothing in ~/.claude: sessions are not persisted, the empty project directory
// claude makes for the temporary repository is removed, claude's own config is only read. Cases
// with claude.ai sync on (baseline, ai-skills-on, inherited-baseline) run a sync round like any
// claude would, which rewrites the bookkeeping in ~/.claude/skills/synced. To check that turning
// sync off only hides the synced skills and plugins, compare those directories and their `.trash`
// before and after a run of the cases with sync off.
import { query, type Options } from '@anthropic-ai/claude-agent-sdk';
import type { ClaudeRuntime } from '@vibench/protocol';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { resolveClaudePath } from '../src/config.ts';
import { ClaudeGuard, readHalt } from '../src/agents/claude/guard.ts';
import { claudeProxy } from '../test/support/claude-proxy.ts';
import { claudeRuntimeOptions } from '../src/agents/claude/runtime.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import type { DriverEvent } from '../src/agents/interface.ts';
import { transcriptPath } from '../src/agents/claude/transcript.ts';
import { createLogger } from '../src/log.ts';

const LOOPBACK = '127.0.0.1,localhost';

/** What only the probe changes. None of it touches the Artifact tools, the skills or the git instructions. */
function probeOnly(options: Options, apiUrl: string): Options {
  const settings = options.settings as { env: Record<string, string> };
  return {
    ...options,
    env: { ...options.env, ANTHROPIC_BASE_URL: apiUrl },
    // Through the proxy, claude's requests to the fake API end in 502 and are retried (curl through
    // the same proxy gets through). Only loopback is exempt, in the settings env because the driver
    // clears NO_PROXY in the process env; the rest of claude's traffic still goes through the proxy.
    settings: { ...settings, env: { ...settings.env, NO_PROXY: LOOPBACK, no_proxy: LOOPBACK } },
    // No transcripts in ~/.claude/projects, and no MCP servers to wait for.
    persistSession: false,
    strictMcpConfig: true,
  };
}

// ---------- cases ----------

/** 调优笔记 4.1. */
const BUILT_IN_MANUAL_ONLY = [
  'code-review',
  'simplify',
  'security-review',
  'init',
  'fewer-permission-prompts',
  'loop',
  'schedule',
  'keybindings-help',
  'run',
  'plugin-authoring',
];
const BUILT_IN: ClaudeRuntime = {
  artifact: 'off',
  claudeAiSkills: false,
  claudeAiPlugins: false,
  gitInstructions: false,
  manualOnlySkills: BUILT_IN_MANUAL_ONLY,
};
const DESIGN_SKILLS: ClaudeRuntime = { ...BUILT_IN, artifact: 'design_skills' };
/** What a shell `cl` started carries, and what anything started from inside a claude session inherits. */
const INHERITED_ENV = { CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_DISABLE_ARTIFACT: '1' };
const ARTIFACT_SKILLS = ['artifact-design', 'artifact-diagramming', 'artifact-capabilities'];

interface Counts {
  version: string | null;
  entrypoint: string | null;
  model: string | null;
  artifactTools: string[];
  artifactSkills: string[];
  claudeAiSkills: number;
  syncedPluginSkills: number;
  manualOnlyListed: string[];
  /** The git section of the Bash tool: `lean` is a short "# Git" list, `full` the commit/PR steps with the Git Safety Protocol. */
  bashGit: 'full' | 'lean' | 'none';
  gitAttribution: boolean;
  gitSnapshot: boolean;
  skills: number;
  /** For `/<skill>` cases: whether claude loaded the skill, and the size of its body. */
  invoked?: { skill: string; loaded: boolean; chars: number };
}
interface Case {
  name: string;
  note: string;
  runtime?: ClaudeRuntime;
  inherit?: Record<string, string>;
  /** Sent as `/<skill>` instead of a prompt. */
  invoke?: string;
  /** The names whose presence in the skill listing is counted; the runtime's list when absent. */
  watch?: string[];
  expect?: (c: Counts) => string[];
}

const no = (label: string, ok: boolean) => (ok ? [] : [label]);
const builtInExpect = (c: Counts) => [
  ...no('no Artifact tool', c.artifactTools.length === 0),
  ...no('no artifact-* skill', c.artifactSkills.length === 0),
  ...no('no anthropic-skills:*', c.claudeAiSkills === 0),
  ...no('no synced plugin skill', c.syncedPluginSkills === 0),
  ...no('no git section in Bash', c.bashGit === 'none'),
  ...no('no git snapshot', !c.gitSnapshot),
  ...no('no manual-only name listed', c.manualOnlyListed.length === 0),
];
const artifactOnExpect = (c: Counts) => [
  ...no('Artifact tools present', c.artifactTools.length > 0),
  ...no('3 artifact-* skills', c.artifactSkills.length === 3),
];
const artifactOffExpect = (c: Counts) => [
  ...no('no Artifact tool', c.artifactTools.length === 0),
  ...no('no artifact-* skill', c.artifactSkills.length === 0),
];
/** artifact-capabilities is manual-only in this mode: without the tools it has nothing to do. */
const designSkillsExpect = (c: Counts) => [
  ...no('no Artifact tool', c.artifactTools.length === 0),
  ...no(
    'artifact-design and artifact-diagramming only',
    [...c.artifactSkills].sort().join() === 'artifact-design,artifact-diagramming',
  ),
];
const invokeCase = (skill: string): Case => ({
  name: `invoke-${skill}`,
  note: `只要设计 skill，发 /${skill}`,
  runtime: DESIGN_SKILLS,
  invoke: skill,
  expect: (c) => [...designSkillsExpect(c), ...no(`/${skill} loaded`, c.invoked?.loaded === true)],
});

const CASES: Case[] = [
  { name: 'baseline', note: '不带运行方式（现状）', watch: [...BUILT_IN_MANUAL_ONLY, 'dataviz'] },
  { name: 'built-in', note: '内置默认', runtime: BUILT_IN, expect: builtInExpect },
  { name: 'artifact-on', note: 'Artifact 全开', runtime: { ...BUILT_IN, artifact: 'on' }, expect: artifactOnExpect },
  { name: 'design-skills', note: '只要设计 skill', runtime: DESIGN_SKILLS, expect: designSkillsExpect },
  {
    name: 'git-on',
    note: 'gitInstructions: true（本机 user settings 是 false）',
    runtime: { ...BUILT_IN, gitInstructions: true },
    expect: (c) => [...no('git section in Bash', c.bashGit !== 'none'), ...no('git snapshot', c.gitSnapshot)],
  },
  {
    name: 'manual-dataviz',
    note: '清单加上 dataviz',
    runtime: { ...BUILT_IN, manualOnlySkills: [...BUILT_IN_MANUAL_ONLY, 'dataviz'] },
    expect: (c) => no('no manual-only name listed (dataviz included)', c.manualOnlyListed.length === 0),
  },
  {
    name: 'ai-skills-on',
    note: 'claude.ai 同步的 skill 开',
    runtime: { ...BUILT_IN, claudeAiSkills: true },
    expect: (c) => no('anthropic-skills:* present', c.claudeAiSkills > 0),
  },
  {
    name: 'inherited-on',
    note: '继承 cli 入口和 DISABLE_ARTIFACT=1，Artifact 全开',
    runtime: { ...BUILT_IN, artifact: 'on' },
    inherit: INHERITED_ENV,
    expect: artifactOnExpect,
  },
  {
    name: 'inherited-off',
    note: '继承 cli 入口和 DISABLE_ARTIFACT=1，内置默认（关）',
    runtime: BUILT_IN,
    inherit: INHERITED_ENV,
    expect: artifactOffExpect,
  },
  {
    name: 'inherited-baseline',
    note: '继承 cli 入口、不带运行方式（参照）',
    inherit: { CLAUDE_CODE_ENTRYPOINT: 'cli' },
    watch: BUILT_IN_MANUAL_ONLY,
  },
  // artifact-design is registered with userInvocable: false, so `/artifact-design` ends the turn
  // without a request; only the model can load it.
  ...ARTIFACT_SKILLS.filter((skill) => skill !== 'artifact-design').map(invokeCase),
];

// ---------- fake API ----------

let trace = false;

interface Captured {
  userAgent: string;
  body: Record<string, unknown>;
}

function fakeApi() {
  const requests: Captured[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (trace) process.stderr.write(`  api ${request.method} ${url.pathname}\n`);
      if (request.method === 'POST' && url.pathname === '/v1/messages') {
        requests.push({
          userAgent: request.headers.get('user-agent') ?? '',
          body: (await request.json()) as Record<string, unknown>,
        });
        return Response.json(
          { type: 'error', error: { type: 'invalid_request_error', message: 'captured by claude-runtime-probe' } },
          { status: 400 },
        );
      }
      return new Response(null, { status: 404 });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, requests, stop: () => server.stop(true) };
}

/** The main loop's request: the first one that offers tools. */
function mainRequest(requests: Captured[]): Captured | undefined {
  return requests.find((r) => Array.isArray(r.body.tools) && (r.body.tools as unknown[]).length > 0);
}

// ---------- counting ----------

const SKILL_HEADER = 'The following skills are available for use with the Skill tool:';
const DEFERRED_HEADER = /^The following deferred tools are (?:now )?available/;
const SKILL_ITEM = /^- (\S+?)(?::(?: |$)|$)/;
const GIT_SNAPSHOT = 'This is the git status at the start of the conversation';

function texts(body: Record<string, unknown>): string[] {
  const out: string[] = [];
  const take = (block: unknown) => {
    if (typeof block === 'string') out.push(block);
    else if (block && typeof block === 'object' && (block as { type?: string }).type === 'text')
      out.push((block as { text: string }).text);
  };
  for (const block of (body.system as unknown[]) ?? []) take(block);
  for (const message of (body.messages as { content: unknown }[]) ?? []) {
    if (typeof message.content === 'string') take(message.content);
    else for (const block of (message.content as unknown[]) ?? []) take(block);
  }
  return out;
}

/** The skill listing runs to the end of its reminder; descriptions can span several lines. */
function skillListing(text: string): string[] {
  const names: string[] = [];
  let inside = false;
  for (const line of text.split('\n')) {
    if (line.startsWith(SKILL_HEADER)) inside = true;
    else if (line.startsWith('</system-reminder>')) inside = false;
    else if (inside) {
      const name = line.match(SKILL_ITEM)?.[1];
      if (name) names.push(name);
    }
  }
  return names;
}

/** Deferred tool names, one per line up to the first line that is not one. */
function deferredListing(text: string): string[] {
  const names: string[] = [];
  let inside = false;
  for (const line of text.split('\n')) {
    if (DEFERRED_HEADER.test(line)) inside = true;
    else if (inside && /^[A-Za-z][\w-]*$/.test(line.trim())) names.push(line.trim());
    else inside = false;
  }
  return names;
}

/** The body claude loaded for `/<skill>`: the text that follows the command's own block. */
function skillBody(all: string[], skill: string): string | undefined {
  const at = all.findIndex((text) => text.includes(`<command-name>/${skill}</command-name>`));
  if (at === -1) return undefined;
  return all.slice(at + 1).find((text) => !text.startsWith('<system-reminder>'));
}

/**
 * Plugin names synced from claude.ai: the plugins under plugins/synced, and those moved to
 * plugins/.trash when sync was turned off in user settings. A plugin is a directory with
 * .claude-plugin/plugin.json; synced ones can sit in a directory named by an id.
 */
function syncedPluginNames(): Set<string> {
  const names = new Set<string>();
  const visit = (dir: string, depth: number) => {
    let manifest: { name?: string } | undefined;
    try {
      manifest = JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')) as { name?: string };
    } catch {
      if (depth < 3) for (const name of subdirectories(dir)) visit(join(dir, name), depth + 1);
      return;
    }
    names.add(manifest.name ?? basename(dir));
  };
  for (const root of ['synced', '.trash']) visit(join(homedir(), '.claude', 'plugins', root), 0);
  return names;
}

function subdirectories(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function count(captured: Captured, spec: Case, plugins: Set<string>) {
  const body = captured.body;
  const tools = (body.tools as { name?: string; description?: string }[]) ?? [];
  const all = texts(body);
  const skills = all.flatMap(skillListing);
  const deferred = all.flatMap(deferredListing);
  const toolNames = [...new Set([...tools.map((t) => t.name ?? ''), ...deferred])];
  const bash = tools.find((t) => t.name === 'Bash')?.description ?? '';
  const billing = all.find((text) => text.startsWith('x-anthropic-billing-header'));
  const watch = spec.watch ?? spec.runtime?.manualOnlySkills ?? [];
  const loaded = spec.invoke === undefined ? undefined : skillBody(all, spec.invoke);
  const counts: Counts = {
    version: captured.userAgent.match(/claude-cli\/([\w.-]+)/)?.[1] ?? null,
    entrypoint: billing?.match(/cc_entrypoint=([\w-]+)/)?.[1] ?? null,
    model: (body.model as string | undefined) ?? null,
    artifactTools: toolNames.filter((name) => name.startsWith('Artifact')),
    artifactSkills: skills.filter((name) => name.startsWith('artifact-')),
    claudeAiSkills: skills.filter((name) => name.startsWith('anthropic-skills:')).length,
    syncedPluginSkills: skills.filter((name) => name.includes(':') && plugins.has(name.split(':')[0]!)).length,
    manualOnlyListed: watch.filter((name) => skills.includes(name)),
    bashGit: /Git Safety Protocol|# Committing changes with git/.test(bash)
      ? 'full'
      : /^# Git$/m.test(bash)
        ? 'lean'
        : 'none',
    gitAttribution: all.some((text) => text.includes('Attribution for git commits')),
    gitSnapshot: all.some((text) => text.includes(GIT_SNAPSHOT)),
    skills: skills.length,
    ...(spec.invoke !== undefined && {
      invoked: { skill: spec.invoke, loaded: loaded !== undefined, chars: loaded?.length ?? 0 },
    }),
  };
  return { counts, skills, toolNames, deferred, skillBody: loaded };
}

// ---------- running one case ----------

interface Init {
  claudeCodeVersion?: string;
  tools: string[];
  skills: string[];
}
interface Context {
  claudePath: string;
  proxy: string;
  model?: string;
  guard: ClaudeGuard;
  cwd: string;
  plugins: Set<string>;
  log: ReturnType<typeof createLogger>;
}

async function runCase(spec: Case, ctx: Context) {
  const api = fakeApi();
  // The driver translates the runtime itself (claudeRuntimeOptions); this copy is only for the report.
  const translated = spec.runtime && claudeRuntimeOptions(spec.runtime);
  const factory: typeof query = ({ prompt, options }) => query({ prompt, options: probeOnly(options ?? {}, api.url) });
  const driver = new SdkDriver(
    () => ctx.claudePath,
    ctx.log,
    'vibench-dispatcher/claude-runtime-probe',
    factory,
    ctx.guard,
    ctx.proxy,
  );
  let init: Init | undefined;
  let exited: DriverEvent | undefined;
  const onEvent = (event: DriverEvent) => {
    if (trace) process.stderr.write(`  event ${traceLine(event)}\n`);
    if (event.type === 'exited') exited = event;
    if (event.type !== 'message') return;
    const message = event.message;
    if (message.type === 'system' && message.subtype === 'init' && !init)
      init = {
        claudeCodeVersion: message.claude_code_version as string | undefined,
        tools: (message.tools as string[]) ?? [],
        skills: (message.skills as string[]) ?? [],
      };
  };
  // The session takes the inherited variables from the process environment when it is created.
  const saved = Object.fromEntries(Object.keys(spec.inherit ?? {}).map((name) => [name, process.env[name]]));
  Object.assign(process.env, spec.inherit);
  try {
    const session = await driver
      .create({ permissions: 'full', cwd: ctx.cwd, planMode: false, model: ctx.model, claudeRuntime: spec.runtime }, onEvent)
      .finally(() => restoreEnv(saved));
    try {
      await session.send(spec.invoke === undefined ? 'say ok' : `/${spec.invoke}`);
      const deadline = Date.now() + 90_000;
      while ((!mainRequest(api.requests) || !init) && !exited && Date.now() < deadline) await Bun.sleep(100);
    } finally {
      await session.stop();
    }
  } finally {
    api.stop();
  }
  const captured = mainRequest(api.requests);
  if (!captured)
    throw new Error(
      `claude sent no request with tools (${api.requests.length} requests; exited: ${JSON.stringify(exited)})`,
    );
  const { counts, skills, toolNames, deferred, skillBody } = count(captured, spec, ctx.plugins);
  const failures = spec.expect?.(counts) ?? [];
  return {
    row: {
      name: spec.name,
      note: spec.note,
      runtime: spec.runtime ?? null,
      inherit: spec.inherit ?? null,
      translated: translated ?? null,
      counts,
      failures,
      result: spec.expect ? (failures.length ? 'FAIL' : 'PASS') : 'REPORT',
      init: init && {
        ...init,
        artifactTools: init.tools.filter((t) => t.startsWith('Artifact')),
        artifactSkills: init.skills.filter((s) => s.startsWith('artifact-')),
        claudeAiSkills: init.skills.filter((s) => s.startsWith('anthropic-skills:')).length,
      },
    },
    request: { tools: toolNames, deferred, skills },
    body: captured.body,
    skillBody,
  };
}

function restoreEnv(saved: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
}

function traceLine(event: DriverEvent): string {
  if (event.type !== 'message') return event.type;
  const { type, subtype } = event.message;
  // A retry carries the HTTP status claude got, the first thing to look at when no request arrives;
  // a result or a user message says what a turn without a request did.
  const detail =
    subtype === 'api_retry' || type === 'result' || type === 'user'
      ? ` ${JSON.stringify(type === 'result' ? { result: event.message.result, errors: event.message.errors } : event.message).slice(0, 600)}`
      : '';
  return `${String(type)}/${String(subtype ?? '')}${detail}`;
}

function gitRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-runtime-probe-'));
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(['git', '-c', 'user.name=Probe', '-c', 'user.email=probe@example.invalid', ...args], {
      cwd: dir,
      stdout: 'ignore',
      stderr: 'pipe',
    });
    if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`);
  };
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'README.md'), 'probe\n');
  git('add', 'README.md');
  git('commit', '-q', '-m', 'init');
  return dir;
}

/** claude makes <config>/projects/<cwd>/memory even when sessions are not persisted; remove both while empty. */
function removeProjectDir(cwd: string) {
  const dir = dirname(transcriptPath(realpathSync(cwd), 'probe', {})!);
  for (const path of [join(dir, 'memory'), dir])
    try {
      rmdirSync(path);
    } catch {
      // Not empty or not there: leave it.
    }
}

// ---------- main ----------

type Row = Awaited<ReturnType<typeof runCase>>['row'];

function table(rows: Row[]): string {
  const head = [
    'case',
    'result',
    'Artifact tools',
    'artifact-*',
    'anthropic-skills',
    'synced plugin',
    'manual listed',
    'Bash git',
    'attribution',
    'git snapshot',
    'skills',
    'entrypoint',
    'init Artifact tools',
    'invoked',
  ];
  const lines = rows.map((r) => [
    r.name,
    r.result,
    String(r.counts.artifactTools.length),
    String(r.counts.artifactSkills.length),
    String(r.counts.claudeAiSkills),
    String(r.counts.syncedPluginSkills),
    `${r.counts.manualOnlyListed.length}${r.counts.manualOnlyListed.length ? ` (${r.counts.manualOnlyListed.join(',')})` : ''}`,
    r.counts.bashGit,
    r.counts.gitAttribution ? 'yes' : 'no',
    r.counts.gitSnapshot ? 'yes' : 'no',
    String(r.counts.skills),
    r.counts.entrypoint ?? '?',
    r.init ? r.init.artifactTools.join(',') || '-' : '?',
    r.counts.invoked ? `${r.counts.invoked.loaded ? 'loaded' : 'not loaded'} ${r.counts.invoked.chars}` : '',
  ]);
  return [head, head.map(() => '---'), ...lines].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
}

function sdkVersion(): string {
  const entry = Bun.resolveSync('@anthropic-ai/claude-agent-sdk', import.meta.dir);
  return (JSON.parse(readFileSync(join(dirname(entry), 'package.json'), 'utf8')) as { version: string }).version;
}

async function main() {
  const { values } = parseArgs({
    options: {
      case: { type: 'string', multiple: true },
      out: { type: 'string' },
      model: { type: 'string' },
      trace: { type: 'boolean' },
      dump: { type: 'boolean' },
    },
  });
  trace = values.trace ?? false;
  const unknown = values.case?.filter((name) => !CASES.some((c) => c.name === name)) ?? [];
  if (unknown.length)
    throw new Error(`unknown case ${unknown.join(', ')}; known: ${CASES.map((c) => c.name).join(', ')}`);
  const selected = values.case?.length ? CASES.filter((c) => values.case!.includes(c.name)) : CASES;
  const proxy = claudeProxy();
  if (proxy === 'none') throw new Error('the probe must go through the proxy; VIBENCH_CLAUDE_PROXY=none is refused');
  const halt = readHalt(join(homedir(), '.halt.claude'));
  if (halt.halted) throw new Error(`~/.halt.claude is present: ${halt.reason}`);
  // Start like a dispatcher outside any claude session: nothing inherited from the shell that runs
  // the probe (a claude session sets CLAUDE_CODE_ENTRYPOINT=cli, herdr's hook reads HERDR_*).
  for (const name of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|HERDR_)/.test(name)) delete process.env[name];
  const claudePath = resolveClaudePath(process.env.VIBENCH_CLAUDE_PATH, process.env.PATH);
  if (!claudePath) throw new Error('claude was not found in PATH');
  const out = resolve(
    values.out ?? join('tmp', 'claude-runtime-probe', new Date().toISOString().replace(/[:.]/g, '-')),
  );
  mkdirSync(join(out, 'cases'), { recursive: true });
  const guard = new ClaudeGuard();
  guard.start();
  const log = createLogger(process.env.VIBENCH_LOG_LEVEL === 'debug' ? 'debug' : 'error');
  const cwd = gitRepo();
  const plugins = syncedPluginNames();
  const rows: Row[] = [];
  try {
    for (const spec of selected) {
      process.stderr.write(`case ${spec.name}: ${spec.note}\n`);
      const { row, request, body, skillBody } = await runCase(spec, {
        claudePath,
        proxy,
        model: values.model,
        guard,
        cwd,
        plugins,
        log,
      });
      const file = (suffix: string) => join(out, 'cases', `${spec.name}${suffix}`);
      writeFileSync(file('.json'), `${JSON.stringify({ ...row, request }, null, 2)}\n`);
      if (skillBody !== undefined) writeFileSync(file('.skill.md'), skillBody);
      if (values.dump) writeFileSync(file('.request.json'), `${JSON.stringify(body, null, 2)}\n`);
      process.stderr.write(`  ${row.result}${row.failures.length ? `: missing ${row.failures.join('; ')}` : ''}\n`);
      rows.push(row);
    }
  } finally {
    guard.close();
    removeProjectDir(cwd);
    rmSync(cwd, { recursive: true, force: true });
  }
  const versions = { claude: rows.find((r) => r.counts.version)?.counts.version ?? null, sdk: sdkVersion() };
  writeFileSync(
    join(out, 'summary.json'),
    `${JSON.stringify({ versions, syncedPlugins: [...plugins], cases: rows }, null, 2)}\n`,
  );
  const report = `claude ${versions.claude}, Agent SDK ${versions.sdk}, model ${rows[0]?.counts.model}; synced plugins: ${[...plugins].join(', ') || '(none)'}\n\n${table(rows)}\n`;
  writeFileSync(join(out, 'table.md'), report);
  process.stdout.write(`${report}\n${out}\n`);
  if (rows.some((r) => r.result === 'FAIL')) process.exit(1);
}

await main();
