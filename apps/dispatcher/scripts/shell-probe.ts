// Whether claude still runs its commands the way src/agents/priority.ts counts on: through the shell file that makes
// them give way, and otherwise exactly as without it. Two parts, both with a real claude and a local API that says
// which tools to call:
//
//   rule      which shell claude picks by itself for several $SHELL and PATH, against claudeShell()
//   commands  the same commands with our shell file and without it, answer by answer: quotes, several lines, the
//             working directory, exit codes, a timeout, a background task and its stop, the user's rc file and hooks,
//             a user setting that names another shell, and the sandbox; and that pkill and killall are ours, first on
//             the PATH (src/agents/kill-guard.ts), though the user's rc file puts /usr/bin before it
//
//   mise exec -- bun run scripts/shell-probe.ts [--show]
//
// Under a minute. It leaves nothing behind and does not leave this machine: HOME and CLAUDE_CONFIG_DIR are empty
// temporary directories, the API key is made up, everything but loopback is refused. --show prints every answer.
// Exit code 1 when anything differs. Run it after an upgrade of Claude Code (kb/docs/claude-code-behavior.md, N19).
import { query, type Options } from '@anthropic-ai/claude-agent-sdk';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { claudeShell, PROCESS_TYPE_VARIABLE, SHELL_VARIABLE } from '../src/agents/priority.ts';
import { resolveClaudePath } from '../src/config.ts';
import { createLogger } from '../src/log.ts';
import { atLocalApi, localApi, refusedText, refusingProxy, type Block } from '../test/support/local-claude.ts';

const MODEL = 'claude-sonnet-5-6';
/** How many claudes at once: more of them only wait for each other. */
const AT_ONCE = 4;

type Env = Record<string, string | undefined>;
interface Step {
  name: string;
  /** From what the step before returned: the id of a background task. */
  call: Block | ((previous: string) => Block);
}
interface Session {
  env: Env;
  settings?: object;
  /** Without our shell file: claude picks. */
  alone?: boolean;
  /** The sleep of its commands, which no other process has. */
  sleep?: string;
  steps: Step[];
}
interface Answer {
  name: string;
  text: string;
  failed: boolean;
}

// As in the launchd job: without it the driver leaves claude's shell alone.
process.env[PROCESS_TYPE_VARIABLE] = 'Interactive';

const { values } = parseArgs({ options: { show: { type: 'boolean', default: false } } });
const bash = (command: string, more: object = {}): Block => ({ tool: 'Bash', input: { command, ...more } });

async function run(claudePath: string, proxy: string, root: string, session: Session) {
  const home = realpathSync(mkdtempSync(join(root, 'run-')));
  const [config, cwd, state] = ['.claude', 'work', 'state'].map((name) => join(home, name)) as [string, string, string];
  for (const dir of [config, cwd, state]) mkdirSync(dir, { recursive: true });
  const rc = `alias hi='echo from-an-alias'\ngreet() { echo "from a function: $1"; }\nexport FROM_RC=yes\nexport PATH="/usr/bin:$PATH"\n`;
  for (const name of ['.zshrc', '.bashrc']) writeFileSync(join(home, name), rc);
  const hook = { type: 'command', command: `cat > /dev/null; echo ran >> '${home}/hooks'` };
  const hooks = { PreToolUse: [{ matcher: 'Bash', hooks: [hook] }], PostToolUse: [{ matcher: 'Bash', hooks: [hook] }] };
  writeFileSync(join(config, 'settings.json'), JSON.stringify({ hooks, ...session.settings }));
  writeFileSync(join(config, '.claude.json'), '{}');

  // Different every time: the directory of the run, the ids of tasks and where their output goes, the sleeps.
  const plain = (text: string) =>
    text
      .replaceAll(home, '~')
      .replace(/\/private\/tmp\/claude-\d+\/\S+\/tasks\//g, 'TASKS/')
      .replace(/\bb[a-z0-9]{8}\b/g, 'ID')
      .replaceAll(session.sleep ?? '?', 'SLEEP');
  const answers: Answer[] = [];
  const { steps } = session;
  const api = localApi(({ results }, n) => {
    const [last] = results;
    if (n > 0 && last) answers.push({ name: steps[n - 1]!.name, text: plain(last.text), failed: last.failed });
    const step = steps[n];
    if (!step) return { text: 'ok' };
    return typeof step.call === 'function' ? step.call(last?.text ?? '') : step.call;
  });
  const factory: typeof query = ({ prompt, options }) => {
    const local: Options = { ...atLocalApi(options!, api.url), persistSession: false };
    if (session.alone) local.env = { ...local.env, [SHELL_VARIABLE]: undefined };
    return query({ prompt, options: local });
  };
  const driver = new SdkDriver(
    () => claudePath,
    createLogger('warn'),
    'vibench-dispatcher/shell-probe',
    factory,
    new ClaudeGuard(),
    proxy,
    undefined,
    undefined,
    state,
  );
  const ended = Promise.withResolvers<void>();
  try {
    const opened = await driver.create(
      {
        permissions: 'full',
        cwd,
        planMode: false,
        model: MODEL,
        interactive: false,
        claudeAuth: { mode: 'api_key', apiKey: 'sk-ant-shell-probe-not-a-key' },
        env: { ...session.env, HOME: home, CLAUDE_CONFIG_DIR: config } as Record<string, string>,
      },
      (event) => {
        if (event.type === 'exited' || (event.type === 'message' && event.message.type === 'result')) ended.resolve();
      },
    );
    try {
      await opened.send('go');
      await Promise.race([ended.promise, Bun.sleep(40_000)]);
    } finally {
      await opened.stop();
    }
    const left = session.sleep ? Bun.spawnSync(['pgrep', '-f', `sleep ${session.sleep}`]).stdout.toString() : '';
    const hookRuns = existsSync(join(home, 'hooks'))
      ? readFileSync(join(home, 'hooks'), 'utf8').split('\n').length - 1
      : 0;
    return { answers, hookRuns, left };
  } finally {
    await api.stop();
  }
}

// ---------- the rule ----------

/** A shell that says where it is: RAN is set in what it runs. */
function marked(path: string, real: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\nRAN='${path}' exec ${real} "$@"\n`);
  chmodSync(path, 0o755);
  return path;
}

function ruleCases(root: string): { name: string; env: Env }[] {
  const PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
  const zsh = marked(join(root, 'mine/zsh'), '/bin/zsh');
  const bashShell = marked(join(root, 'mine/bash'), '/bin/bash');
  const fish = marked(join(root, 'mine/fish'), '/bin/sh');
  const first = `${dirname(zsh)}:${PATH}`;
  return [
    { name: '$SHELL is zsh', env: { SHELL: '/bin/zsh', PATH } },
    { name: '$SHELL is bash', env: { SHELL: '/bin/bash', PATH } },
    { name: '$SHELL is a zsh outside the PATH', env: { SHELL: zsh, PATH } },
    { name: '$SHELL is a bash outside the PATH', env: { SHELL: bashShell, PATH } },
    { name: '$SHELL is fish', env: { SHELL: fish, PATH } },
    { name: '$SHELL is not set, another zsh first in the PATH', env: { PATH: first } },
    { name: '$SHELL is a zsh that is not there', env: { SHELL: '/nowhere/zsh', PATH: first } },
    { name: '$SHELL is a bash that is not there', env: { SHELL: '/nowhere/bash', PATH: first } },
  ];
}

// ---------- the commands ----------

/** Looks for `sleep <seconds>`. The brackets keep pgrep from finding the command that looks. */
const running = (seconds: string) =>
  bash(`sleep 0.3; pgrep -f "sleep [${seconds[0]}]${seconds.slice(1)}" > /dev/null && echo running || echo gone`);

/** `sleep` is a number of seconds no other process sleeps; a digit behind it tells the commands apart. */
function commands(sleep: string): Step[] {
  return [
    {
      name: 'quotes',
      call: bash(`printf '<%s>' "a  b" 'c"d' e\\'f $'g\\th' "$((1+2))" '' '中文 ✓' '*' "\\$HOME" '\`x\`'; echo`),
    },
    {
      name: 'several lines',
      call: bash(`for word in one two; do\n  echo "$word"\ndone\ncat <<'EOF'\n  $kept "as it is" \\\nEOF`),
    },
    { name: 'rc file', call: bash('hi; greet "x y"; echo "$FROM_RC"') },
    { name: 'cd', call: bash('mkdir -p "sub dir" && cd "sub dir" && pwd') },
    { name: 'the directory stays', call: bash('pwd; echo "$PWD"; cd ..') },
    { name: 'exit code', call: bash('echo out; echo err >&2; exit 3') },
    { name: 'a command that is not there', call: bash('no-such-command-anywhere') },
    { name: 'a pattern without a match', call: bash('echo no-such-file-*') },
    { name: 'pipe', call: bash(`printf 'b\\na\\n' | sort | tr a-z A-Z`) },
    { name: 'stdin', call: bash('cat; echo "end $?"') },
    { name: 'redirected stdin', call: bash('echo inside > in.txt; tr a-z A-Z < in.txt') },
    { name: 'a signal', call: bash('kill -TERM $$') },
    { name: 'large output', call: bash('seq 1 20000 | tail -c 60000 | cksum; seq 1 3000') },
    { name: 'arguments', call: bash('echo "$#"; echo "${0##*/}"; echo "$-" | tr -d "\\n" | wc -c') },
    // It goes on in the background.
    { name: 'timeout', call: bash(`echo before; sleep ${sleep}1`, { timeout: 1500 }) },
    { name: 'after it', call: running(`${sleep}1`) },
    { name: 'in the background', call: bash(`echo started; sleep ${sleep}2`, { run_in_background: true }) },
    {
      name: 'stopping it',
      call: (text) => ({ tool: 'TaskStop', input: { task_id: /ID: (\S+?)\./.exec(text)?.[1] ?? '?' } }),
    },
    { name: 'after stopping it', call: running(`${sleep}2`) },
  ];
}
const PRIORITY: Step = {
  name: 'priority',
  call: bash('echo "$SHELL"; ps -o pri= -p $$; sh -c \'ps -o pri= -p $$\''),
};
/** In a sh: claude has a function named pkill in its own shell. */
const GUARD: Step = { name: 'pkill and killall', call: bash("sh -c 'command -v pkill; command -v killall'") };
const SANDBOX: Step[] = [
  { name: 'writing in the project', call: bash('echo in > file && cat file') },
  { name: 'writing outside of it', call: bash('echo out > "$HOME/outside"') },
  { name: 'exit code', call: bash('exit 4') },
];
/** Without background tasks claude ends a command at its timeout. */
const endedAtTimeout = (sleep: string): Step[] => [
  { name: 'timeout', call: bash(`echo before; sh -c 'sleep ${sleep}1; echo after'`, { timeout: 1500 }) },
  { name: 'after it', call: running(`${sleep}1`) },
];

/** Each runs twice, with our shell file and without it. */
interface Group {
  name: string;
  env: Env;
  settings?: object;
  steps: (sleep: string) => Step[];
}
const own = (SHELL: string): Env => ({ SHELL, PATH: process.env.PATH });
const GROUPS: Group[] = [
  { name: 'zsh', env: own('/bin/zsh'), steps: commands },
  { name: 'bash', env: own('/bin/bash'), steps: commands },
  {
    name: 'no background tasks',
    env: { ...own('/bin/zsh'), CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' },
    steps: endedAtTimeout,
  },
  {
    name: 'sandbox',
    env: own('/bin/zsh'),
    settings: { sandbox: { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false } },
    steps: () => SANDBOX,
  },
];

// ---------- main ----------

async function inTurns<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  const worker = async () => {
    for (const [index, item] of queue) results[index] = await work(item);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

async function main(): Promise<boolean> {
  for (const name of Object.keys(process.env))
    if (/^(CLAUDE|ANTHROPIC_|HERDR_|SHELL$)/.test(name)) delete process.env[name];
  const claudePath = resolveClaudePath(process.env.VIBENCH_CLAUDE_PATH, process.env.PATH);
  if (!claudePath) throw new Error('claude was not found in PATH');
  const proxy = await refusingProxy();
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-shell-probe-')));
  let ok = true;
  const check = (good: boolean, what: string) => {
    ok &&= good;
    console.log(`${good ? 'PASS' : 'FAIL'} ${what}`);
  };
  const start = (session: Session) => run(claudePath, proxy.url, root, session);
  try {
    const cases = ruleCases(root);
    const which: Step[] = [{ name: 'which', call: bash('echo "${RAN:-$0}"') }];
    const ran = await inTurns(cases, ({ env }) => start({ env, alone: true, steps: which }));
    for (const [index, { name, env }] of cases.entries()) {
      const [picked, expected] = [ran[index]!.answers[0]?.text, claudeShell(env)];
      check(!!picked && picked.trim() === expected, `rule: ${name}: claude picks ${picked}, we expect ${expected}`);
    }

    const sessions = GROUPS.flatMap(({ name, env, settings, steps }, n) =>
      [true, false].map((alone): Session => {
        const sleep = `${n + 1}${Number(alone)}${process.pid}`;
        const last = name === 'sandbox' ? [] : [GUARD, PRIORITY];
        return { env, settings, alone, sleep, steps: [...steps(sleep), ...last] };
      }),
    );
    const other = marked(join(root, 'named/bash'), '/bin/bash');
    sessions.push({ env: own('/bin/zsh'), settings: { env: { [SHELL_VARIABLE]: other } }, steps: which });
    const results = await inTurns(sessions, start);
    for (const [n, { name }] of GROUPS.entries()) {
      const [without, ours] = [results[2 * n]!, results[2 * n + 1]!];
      for (const [index, step] of sessions[2 * n]!.steps.entries()) {
        if (step === PRIORITY) continue;
        const [a, b] = [without.answers[index], ours.answers[index]];
        const same = !!a && a.name === step.name && a.text === b?.text && a.failed === b.failed;
        check(same, `${name}: ${step.name}`);
        if (!same || values.show) console.log(`  without: ${show(a)}\n  ours:    ${show(b)}`);
      }
      const hooks = `the user's hooks ran ${ours.hookRuns} times, ${without.hookRuns} without`;
      check(without.hookRuns > 0 && without.hookRuns === ours.hookRuns, `${name}: ${hooks}`);
      check(!without.left && !ours.left, `${name}: nothing is left once the session has ended`);
      if (name === 'sandbox') continue;
      const guard = ours.answers.at(-2)?.text.trim();
      check(guard === '~/state/guards/bin/pkill\n~/state/guards/bin/killall', `${name}: pkill and killall are ${guard?.replace('\n', ' and ')}`);
      const [plainly, lowered] = [without, ours].map(({ answers }) => answers.at(-1)?.text.trim().split(/\s+/) ?? []);
      const low = lowered!.slice(1).length === 2 && lowered!.slice(1).every((pri) => Number(pri) <= 20);
      check(low, `${name}: $SHELL and the priorities are ${lowered}; ${plainly} without`);
    }
    const named = results.at(-1)!.answers[0]?.text;
    check(named === other, `a shell named in the user's settings is the one that runs: ${named}`);
    console.log(refusedText(proxy));
  } finally {
    proxy.stop();
    rmSync(root, { recursive: true, force: true });
  }
  return ok;
}

const show = (answer?: Answer) =>
  answer ? `${answer.failed ? 'failed ' : ''}${JSON.stringify(answer.text.slice(0, 400))}` : 'no answer';

process.exit((await main()) ? 0 : 1);
