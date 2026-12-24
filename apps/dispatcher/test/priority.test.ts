// What gives way when the machine is busy (src/agents/priority.ts): the shell of claude's commands, codex and agy.
// The rule claude picks a shell by is held against a real claude in scripts/shell-probe.ts.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { claudeShell, PROCESS_TYPE_VARIABLE, yielding, yieldingShell } from '../src/agents/priority.ts';
import { StdioRpc, type ProcessExit } from '../src/agents/stdio-rpc.ts';
import { createLogger } from '../src/log.ts';
import { processRecorder, processTable, readAgentProcesses } from '../src/orphans.ts';

let root: string;
beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "vibench priority it's-")));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

function program(path: string, content: string): string {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, 0o755);
  return path;
}

const PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
/** Utility, and what a job of launchd without a ProcessType gets; an ordinary program has 31. */
const LOWERED = 20;

describe('claudeShell', () => {
  test('$SHELL when it is a zsh or a bash', () => {
    expect(claudeShell({ SHELL: '/bin/zsh', PATH })).toBe('/bin/zsh');
    expect(claudeShell({ SHELL: '/bin/bash', PATH })).toBe('/bin/bash');
    const own = program(join(root, 'own/zsh'), '#!/bin/sh\n');
    expect(claudeShell({ SHELL: own, PATH })).toBe(own);
  });

  test('another shell, or none: the first zsh of the PATH', () => {
    const fish = program(join(root, 'own/fish'), '#!/bin/sh\n');
    expect(claudeShell({ SHELL: fish, PATH })).toBe('/bin/zsh');
    expect(claudeShell({ PATH })).toBe('/bin/zsh');
    const other = program(join(root, 'first/zsh'), '#!/bin/sh\n');
    expect(claudeShell({ SHELL: fish, PATH: `${join(root, 'first')}:${PATH}` })).toBe(other);
  });

  test('one that is not there: the first of the same name', () => {
    expect(claudeShell({ SHELL: '/nowhere/bash', PATH })).toBe('/bin/bash');
    expect(claudeShell({ SHELL: '/nowhere/zsh', PATH })).toBe('/bin/zsh');
    // Without a PATH that has one, the usual places.
    expect(claudeShell({ PATH: '/nowhere' })).toBe('/bin/zsh');
  });
});

describe('yieldingShell', () => {
  const run = (file: string, args: string[]) => Bun.spawnSync([file, ...args], { stdin: 'ignore' }).stdout.toString();

  test('runs the shell with the arguments as they are, whatever is in them, one step lower and as the same process', async () => {
    const file = yieldingShell('/bin/zsh', join(root, 'shells'))!;
    const text = fc.string({ unit: 'binary', maxLength: 40 }).filter((value) => !value.includes('\0'));
    fc.assert(
      fc.property(fc.array(text, { minLength: 1, maxLength: 60 }), (args) => {
        expect(
          run(file, ['-f', '-c', `printf '%s\\0' "$@"`, 'name', ...args])
            .split('\0')
            .slice(0, -1),
        ).toEqual(args);
      }),
      { seed: 20261222, numRuns: 8 },
    );
    const child = Bun.spawn([file, '-f', '-c', 'echo $$ $0; ps -o pri= -p $$'], { stdout: 'pipe' });
    const [first, pri] = (await new Response(child.stdout).text()).trim().split('\n');
    expect(first).toBe(`${child.pid} /bin/zsh`);
    expect(Number(pri)).toBe(LOWERED);
  });

  test('a file for each shell, with its name; quotes in a path do no harm', () => {
    const dir = join(root, 'shells');
    const odd = program(join(root, "it's mine/bash"), '#!/bin/sh\necho odd "$1"\n');
    expect(yieldingShell('/bin/bash', dir)).toBe(join(dir, 'bin/bash'));
    expect(yieldingShell(odd, dir)).toBe(join(dir, odd));
    expect(run(join(dir, odd), ['x  y'])).toBe('odd x  y\n');
    expect(run(join(dir, 'bin/bash'), ['-c', 'echo "$0"'])).toBe('/bin/bash\n');
  });

  test('written again when it is gone or old, and only then', () => {
    const dir = join(root, 'again');
    // Its own path, not the returned one: what is deleted and overwritten here is always a file of this test.
    const file = join(dir, 'bin/zsh');
    expect(yieldingShell('/bin/zsh', dir)).toBe(file);
    const content = readFileSync(file, 'utf8');
    const { ino } = statSync(file);
    yieldingShell('/bin/zsh', dir);
    expect(statSync(file).ino).toBe(ino);
    rmSync(file);
    yieldingShell('/bin/zsh', dir);
    expect(readFileSync(file, 'utf8')).toBe(content);
    expect(lstatSync(file).isFile()).toBe(true);
    writeFileSync(file, '#!/bin/sh\nexec /bin/zsh "$@"\n');
    yieldingShell('/bin/zsh', dir);
    expect(readFileSync(file, 'utf8')).toBe(content);
    expect(statSync(file).mode & 0o777).toBe(0o700);
    expect(readdirSync(join(dir, 'bin'))).toEqual(['zsh']);
  });
});

// The path of the file is made from $SHELL and the PATH, and shells are programs the user owns (Homebrew) or needs.
// Every "shell of the user" here is a stand-in under `root`, so that a rule that breaks harms nothing either.
describe('yieldingShell leaves everything outside its directory alone', () => {
  /** Everything under `base` but the directory `dir` and what is in it: names, kinds, inodes and contents. */
  function outside(base: string, dir: string): string[] {
    return readdirSync(base, { recursive: true, withFileTypes: true })
      .map((entry) => ({ entry, path: join(entry.parentPath, entry.name) }))
      .filter(({ entry, path }) => !path.startsWith(`${dir}/`) && !(path === dir && entry.isDirectory()))
      .map(({ entry, path }) => {
        const { ino, mode } = lstatSync(path);
        return `${path} ${ino} ${mode} ${entry.isFile() ? readFileSync(path, 'utf8') : ''}`;
      })
      .sort();
  }

  /** A state directory `depth` levels below a folder with the user's shell in it. */
  function place(depth = 1) {
    const base = mkdtempSync(join(root, 'place-'));
    const theirs = join(base, 'theirs');
    program(join(theirs, 'bin/zsh'), '#!/bin/sh\necho theirs\n');
    const dir = join(base, ...Array.from({ length: depth }, (_, n) => `state${n}`), 'shells');
    mkdirSync(dirname(dir), { recursive: true });
    return { base, theirs, dir };
  }

  function refused(shell: string, { base, dir }: ReturnType<typeof place>): void {
    const before = outside(base, dir);
    expect(yieldingShell(shell, dir)).toBeUndefined();
    expect(outside(base, dir)).toEqual(before);
  }

  test('a path that climbs out of it', () => {
    const at = place();
    refused('/../../theirs/bin/zsh', at);
    refused('/../bin/zsh', at);
    expect(existsSync(at.dir)).toBe(false);
  });

  test('a link in place of the directory, or of one in it, to where the shells of the user are', () => {
    const whole = place();
    symlinkSync(whole.theirs, whole.dir);
    refused('/bin/zsh', whole);

    const part = place();
    mkdirSync(part.dir);
    symlinkSync(join(part.theirs, 'bin'), join(part.dir, 'bin'));
    refused('/bin/zsh', part);

    const nowhere = place();
    symlinkSync(join(nowhere.base, 'not there'), nowhere.dir);
    refused('/bin/zsh', nowhere);
  });

  test('a link in place of the file, or of the one it is written to first: the link goes, its target stays', () => {
    const { base, theirs, dir } = place();
    const file = join(dir, 'bin/zsh');
    mkdirSync(dirname(file), { recursive: true });
    symlinkSync(join(theirs, 'bin/zsh'), file);
    symlinkSync(join(theirs, 'bin/zsh'), `${file}.${process.pid}`);
    const before = outside(base, dir);
    expect(yieldingShell('/bin/zsh', dir)).toBe(file);
    expect(outside(base, dir)).toEqual(before);
    expect(lstatSync(file).isFile()).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain('taskpolicy');
  });

  test('any path, with links on the way: a file in it, or none', () => {
    // At most 5 steps up from 6 levels down: even without the rule nothing outside `base` is reached.
    const step = fc.constantFrom('..', '.', '', 'bin', 'link', 'opt');
    fc.assert(
      fc.property(fc.array(step, { maxLength: 5 }), fc.boolean(), (steps, linked) => {
        const { base, theirs, dir } = place(6);
        if (linked) {
          mkdirSync(join(dir, 'opt'), { recursive: true });
          symlinkSync(theirs, join(dir, 'link'));
          symlinkSync(join(theirs, 'bin'), join(dir, 'opt/bin'));
        }
        const before = outside(base, dir);
        const file = yieldingShell(`/${[...steps, 'zsh'].join('/')}`, dir);
        expect(outside(base, dir)).toEqual(before);
        if (file) expect(realpathSync(file).startsWith(`${dir}/`)).toBe(true);
      }),
      { seed: 20261222, numRuns: 150 },
    );
  });
});

describe('codex and agy', () => {
  const saved = process.env[PROCESS_TYPE_VARIABLE];
  beforeEach(() => {
    process.env[PROCESS_TYPE_VARIABLE] = 'Interactive';
  });
  afterEach(() => {
    if (saved === undefined) delete process.env[PROCESS_TYPE_VARIABLE];
    else process.env[PROCESS_TYPE_VARIABLE] = saved;
  });

  test('run as they are from a dispatcher that is background work itself', () => {
    expect(yielding('/bin/sh', ['-c', 'true'])[0]).toBe('/usr/sbin/taskpolicy');
    delete process.env[PROCESS_TYPE_VARIABLE];
    expect(yielding('/bin/sh', ['-c', 'true'])).toEqual(['/bin/sh', ['-c', 'true']]);
  });

  test('a program that cannot be run is left for its own spawn to report', () => {
    expect(yielding('/nowhere/codex', ['app-server'])).toEqual(['/nowhere/codex', ['app-server']]);
    expect(yielding('no-such-program', [], PATH)).toEqual(['no-such-program', []]);
  });

  test('run one step lower under the pid they were started with, and leave no process and no record', async () => {
    const state = join(root, 'state');
    const log = createLogger('error');
    // Answers with its pid and priority, and has a child that outlives its input.
    const agent = program(
      join(root, 'agent'),
      `#!/bin/sh\nsleep 300 &\nread -r line\necho '{"id":1,"result":{"pid":'$$',"pri":'$(ps -o pri= -p $$)',"args":"'"$*"'"}}'\nwait\n`,
    );
    const exited = Promise.withResolvers<ProcessExit>();
    const rpc = new StdioRpc(
      {
        agent: 'codex',
        name: 'Codex',
        command: agent,
        args: ['app-server', '--listen', 'stdio://'],
        env: { PATH },
        jsonrpc: false,
        exitGraceMs: 0,
        timeoutMs: 10_000,
        record: processRecorder(state, log),
      },
      { message: () => {}, exit: exited.resolve },
    );
    try {
      expect(await rpc.request('initialize', {})).toEqual({
        pid: rpc.pid,
        pri: LOWERED,
        args: 'app-server --listen stdio://',
      });
      expect(readAgentProcesses(state, log).groups.map(({ record }) => record.pid)).toEqual([rpc.pid]);
    } finally {
      await rpc.close();
    }
    await exited.promise;
    // Its child was sent SIGKILL by then; the system lists it until it is done with it. One left alone sleeps 300 s.
    while (processTable().some(({ pgid }) => pgid === rpc.pid)) await Bun.sleep(25);
    expect(readAgentProcesses(state, log).groups).toEqual([]);
    expect(readdirSync(join(state, 'agent-processes'))).toEqual([]);
  });
});
