// pkill and killall in a session (src/agents/kill-guard.sh): they end what the session started, or nothing at all.
//
// This process is the dispatcher, a bash below it is the agent, and what the bash starts belongs to the session. Every
// process that is matched here is a sleep of the test itself under a name of its own, `mark`, and every pattern is that
// name. Where a pattern reaches further (the command of 2026-12-23), the system's pkill is a stand-in that signals nobody.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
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
import { join } from 'node:path';
import type { Subprocess } from 'bun';
import { AGENT_PARENT_VARIABLE, killGuard } from '../src/agents/kill-guard.ts';
import { createLogger, type Logger } from '../src/log.ts';

const SYSTEM = '/usr/bin:/bin:/usr/sbin:/sbin';
const onMac = process.platform === 'darwin';

interface Result {
  code: number;
  out: string;
  err: string;
}

/** A session: the agent, which runs commands one after the other, with a directory for the files of the case. */
class Session {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-guard-')));
  /** The name of the processes of this case, short enough for Linux. */
  readonly mark = `vb${randomUUID().slice(0, 8)}`;
  readonly agentName = `ag${randomUUID().slice(0, 8)}`;
  private readonly agent: Subprocess<'pipe', 'pipe', 'ignore'>;
  private readonly answers: AsyncIterator<string>;
  private readonly own: number[] = [];
  private readonly others: Subprocess[] = [];

  /** `system` comes before the directories of the system, `own` replaces variables of the agent. */
  constructor({ system, own = {} }: { system?: string; own?: Record<string, string> } = {}) {
    symlinkSync('/bin/sleep', join(this.root, this.mark));
    symlinkSync('/bin/bash', join(this.root, this.agentName));
    const path = [system, SYSTEM].filter(Boolean).join(':');
    this.agent = Bun.spawn([join(this.root, this.agentName)], {
      env: { PATH: path, ...killGuard({ PATH: path }, createLogger('error'), shared), ...own },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'ignore',
    });
    this.answers = lines(this.agent.stdout);
  }

  get agentPid(): number {
    return this.agent.pid;
  }

  private async ask(command: string): Promise<string> {
    this.agent.stdin.write(`${command}\n`);
    this.agent.stdin.flush();
    return (await this.answers.next()).value;
  }

  /** A process of the session, once it runs under its name: bash is a copy of the agent until then. */
  async start(...args: string[]): Promise<number> {
    const program = `'${join(this.root, this.mark)}' ${args.join(' ') || '60'}`;
    const running = `until /bin/ps -o command= -p $! | grep -q ${this.mark}; do :; done`;
    const pid = Number(await this.ask(`${program} >/dev/null 2>&1 & ${running}; echo $!`));
    this.own.push(pid);
    return pid;
  }

  /** A process that is not of the session. */
  startOther(...args: string[]): number {
    const other = Bun.spawn([join(this.root, this.mark), ...(args.length ? args : ['60'])], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    this.others.push(other);
    return other.pid;
  }

  async run(command: string): Promise<Result> {
    const [out, err] = [join(this.root, 'out'), join(this.root, 'err')];
    const code = Number(await this.ask(`( ${command} ) >'${out}' 2>'${err}' </dev/null; echo $?`));
    return { code, out: readFileSync(out, 'utf8'), err: readFileSync(err, 'utf8') };
  }

  /** What ended the process, KILL being this very question: any signal it got before is the answer instead. */
  async endedBy(pid: number): Promise<string> {
    const other = this.others.find((process) => process.pid === pid);
    if (!other) return `SIG${await this.ask(`kill -KILL ${pid} 2>/dev/null; wait ${pid}; kill -l $?`)}`;
    other.kill('SIGKILL');
    await other.exited;
    return other.signalCode!;
  }

  async end(): Promise<void> {
    for (const pid of this.own) await this.endedBy(pid);
    for (const { pid } of this.others) await this.endedBy(pid);
    this.agent.kill('SIGKILL');
    await this.agent.exited;
    rmSync(this.root, { recursive: true, force: true });
  }
}

async function* lines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string, string> {
  let rest = '';
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = parts.pop()!;
    yield* parts;
  }
  return 'the agent has ended';
}

/**
 * Everything that is run, written once for the whole file: macOS scans a new program when it is first run, one after the
 * other for the whole machine. `shared` is the state directory; below it, a directory for each set of stand-ins.
 */
let shared: string;
/** Stand-ins for pkill and killall that say they ran and signal nobody. All else is the system's. */
let harmless: string;
/** What the script finds on Linux: a uname that says so, and a pgrep that notes what it is asked (see `linux`). */
let linuxPrograms: string;
beforeAll(() => {
  shared = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-guard-state-')));
  const program = (name: string, script: string) => {
    writeFileSync(join(shared, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return join(shared, name);
  };
  const ran = program('ran', 'echo RAN "${0##*/}" "$@"');
  const fails = program('fails', 'exit 3');
  const uname = program('uname', 'echo Linux');
  const pgrep = program('pgrep', 'echo "$*" >>"$ASKED"\ncase $NEWEST$* in yes*-n*) echo $PPID ;; *) cat "$FOUND" ;; esac');
  const directory = (name: string, links: Record<string, string>) => {
    mkdirSync(join(shared, name));
    for (const [link, target] of Object.entries(links)) symlinkSync(target, join(shared, name, link));
    return join(shared, name);
  };
  harmless = directory('harmless', { pkill: ran, killall: ran });
  linuxPrograms = directory('linux', { pkill: ran, killall: ran, uname, pgrep });
  for (const name of ['ps', 'awk', 'pgrep', 'uname']) directory(`without-${name}`, { pkill: ran, [name]: fails });
});
afterAll(() => rmSync(shared, { recursive: true, force: true }));

let sessions: Session[] = [];
function session(options?: ConstructorParameters<typeof Session>[0]): Session {
  const started = new Session(options);
  sessions.push(started);
  return started;
}
let scratch: string;
beforeEach(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-guard-programs-')));
});
afterEach(async () => {
  await Promise.all(sessions.map((one) => one.end()));
  sessions = [];
  rmSync(scratch, { recursive: true, force: true });
});

/** Both commands, as they are used to end the processes of the case. */
const COMMANDS: [string, (mark: string) => string][] = [
  ['pkill', (mark) => `pkill -f ${mark}`],
  ...(onMac ? ([['killall', (mark: string) => `killall ${mark}`]] as [string, (mark: string) => string][]) : []),
];

describe.each(COMMANDS)('%s in a session', (name, command) => {
  test('ends what the session started, and says nothing', async () => {
    const it = session();
    const pids = [await it.start(), await it.start('61')];
    expect(await it.run(command(it.mark))).toEqual({ code: 0, out: '', err: '' });
    for (const pid of pids) expect(await it.endedBy(pid)).toBe('SIGTERM');
  });

  test('with one that is not of the session signals none, and names both', async () => {
    const it = session();
    const [own, other] = [await it.start(), it.startOther()];
    const { code, out, err } = await it.run(command(it.mark));
    expect({ code, out }).toEqual({ code: 1, out: '' });
    expect(err).toStartWith(
      `${name}: nothing was signalled. 1 of the 2 matching processes was not started by this session:\n`,
    );
    expect(err).toContain(`\n  ${other} ${`${join(it.root, it.mark)} 60`.slice(0, 80)}\n`);
    expect(err).toContain(`end them by PID: kill ${own}\n`);
    expect([await it.endedBy(own), await it.endedBy(other)]).toEqual(['SIGKILL', 'SIGKILL']);
  });

  test('that matches nothing answers as the system does', async () => {
    const it = session();
    const system = await it.run(command(it.mark).replace(name, `/usr/bin/${name}`));
    expect(system.code).toBe(1);
    expect(await it.run(command(it.mark))).toEqual(system);
  });

  test('outside of a session is the one of the system', async () => {
    const it = session({ own: { [AGENT_PARENT_VARIABLE]: '' } });
    const [own, other] = [await it.start(), it.startOther()];
    expect(await it.run(command(it.mark))).toEqual({ code: 0, out: '', err: '' });
    expect([await it.endedBy(own), await it.endedBy(other)]).toEqual(['SIGTERM', 'SIGTERM']);
  });

  test('signals none when the agent is not above it, though the session started them', async () => {
    const it = session();
    const [own, other] = [await it.start(), it.startOther()];
    // As for a script that was left in the background: nothing above it has the dispatcher as its parent.
    const { code, err } = await it.run(`${AGENT_PARENT_VARIABLE}=${other} ${command(it.mark)}`);
    expect(code).toBe(1);
    expect(err).toContain('no longer runs under the agent of a session');
    expect(err).toContain(`\n  ${own} `);
    expect([await it.endedBy(own), await it.endedBy(other)]).toEqual(['SIGKILL', 'SIGKILL']);
  });
});

test('the signal is the one it is told', async () => {
  const it = session();
  const pid = await it.start();
  expect(await it.run(`pkill -INT -f ${it.mark}`)).toEqual({ code: 0, out: '', err: '' });
  // bash starts what it puts into the background with INT ignored: HUP is the one that arrives.
  expect(await it.run(`pkill -HUP -f ${it.mark}`)).toEqual({ code: 0, out: '', err: '' });
  expect(await it.endedBy(pid)).toBe('SIGHUP');
});

test('of many processes it lists five', async () => {
  const it = session();
  const others = Array.from({ length: 7 }, () => it.startOther());
  const { code, err } = await it.run(`pkill -f ${it.mark}`);
  expect(code).toBe(1);
  expect(err).toContain('7 of the 7 matching processes were not started by this session, for example:\n');
  const listed = [...err.matchAll(/^ {2}(\d+) /gm)].map(([, pid]) => Number(pid));
  expect(listed).toHaveLength(5);
  expect(others).toEqual(expect.arrayContaining(listed));
  expect(err).not.toContain('by PID: kill ');
});

describe('where the explanation goes', () => {
  async function refused(redirect: string) {
    const it = session();
    it.startOther();
    return it.run(`pkill -f ${it.mark} ${redirect}`);
  }
  const text = expect.stringContaining('nothing was signalled');

  test('to stderr', async () => {
    expect(await refused('')).toEqual({ code: 1, out: '', err: text });
  });

  test.each(['2>/dev/null', '2>&-'])('to stdout with %s', async (redirect) => {
    expect(await refused(redirect)).toEqual({ code: 1, out: text, err: '' });
  });

  test('nowhere when both are thrown away; the exit code is left', async () => {
    expect(await refused('>/dev/null 2>&1')).toEqual({ code: 1, out: '', err: '' });
  });
});

test('in a session inside of another one goes by the inner agent, and comes to an end', async () => {
  // The guard of the outer dispatcher, with this one on both sides of it.
  const outer = killGuard({ PATH: SYSTEM }, createLogger('error'), join(scratch, 'outer')).PATH!;
  const it = session({ system: `${outer}:${join(shared, 'guards/bin')}` });
  const own = await it.start();
  expect(await it.run(`pkill -f ${it.mark}`)).toEqual({ code: 0, out: '', err: '' });
  expect(await it.endedBy(own)).toBe('SIGTERM');
});

test.if(onMac)('the agent itself does not belong to what its session may end', async () => {
  const it = session();
  for (const command of [`killall ${it.agentName}`, `pkill -a -f ${it.agentName}`]) {
    const { code, err } = await it.run(command);
    expect(code).toBe(1);
    expect(err).toContain(`\n  ${it.agentPid} `);
    expect(err).toContain('(the agent of this session)');
  }
});

describe('options', () => {
  test('that are not known: nothing is signalled, whatever they mean', async () => {
    const it = session({ system: harmless });
    await it.start();
    const { mark } = it;
    const table = [`-Z -f ${mark}`, `-fZ ${mark}`, `--weird -f ${mark}`, '-f -P', `-F - -f ${mark}`, `-F /dev/fd/0 ${mark}`];
    for (const args of table) {
      const { code, out, err } = await it.run(`pkill ${args}`);
      expect({ args, code, out }).toEqual({ args, code: 1, out: '' });
      expect(err).toStartWith('pkill: nothing was signalled. Which processes it would match cannot be told: ');
    }
  });

  test('that only print are passed on, an empty pattern is not', async () => {
    const it = session({ system: harmless });
    expect((await it.run('pkill --help')).out).toBe('RAN pkill --help\n');
    expect((await it.run('pkill')).out).toBe('RAN pkill\n');
    expect(await it.run("pkill -f ''")).toMatchObject({ code: 1, out: '' });
    expect(await it.run("pkill ''")).toMatchObject({ code: 1, out: '' });
  });

  // Written after the pattern, options are patterns on macOS: the command of 2026-12-23 01:30:59 matched everything with
  // -n, -u or 501 in its arguments, and ended sessions and programs of the user. The pkill behind the guard is not real.
  test.if(onMac)(
    'after the pattern, as on 2026-12-23: nothing is signalled, and it says how they are read',
    async () => {
      const it = session({ system: harmless });
      it.startOther('-n', '-u');
      const { code, out } = await it.run(`pkill -f ${it.mark} -n -u $(id -u) 2>/dev/null; echo "code $?"`);
      expect(code).toBe(0);
      expect(out).toContain('nothing was signalled');
      expect(out).toContain('reads what comes after the first pattern as patterns too, here: -n -u. Options go before');
      expect(out).toEndWith('code 1\n');
      expect(out).not.toContain('RAN');
      // Options can be patterns on purpose: nothing to say about those after --.
      expect((await it.run(`pkill -f -- ${it.mark} -n`)).err).not.toContain('Options go before');
    },
  );

  // The same options for the system's pkill itself, which prints what it signals, here with signal 0: that does nothing.
  test.if(onMac)('match what they match for the pkill of the system', async () => {
    const it = session({ system: harmless });
    const { mark } = it;
    // No agent: the explanation lists all of them, five at most.
    const [first, second] = [await it.start('61'), await it.start('62')];
    const [upper, last] = [it.startOther('63', '64'), it.startOther('61')];
    const pidfile = join(scratch, 'pid');
    writeFileSync(pidfile, `${second}\n`);
    const table = [
      `-f ${mark}`,
      `-fl -- ${mark}`,
      `-if ${mark.toUpperCase()}`,
      `-nf ${mark}`,
      `-f -o ${mark}`,
      `-f '${mark} 61'`,
      `-f '${mark} 6[23]' ${mark}.61`,
      `-xf '.*${mark} 61'`,
      `-x ${mark}`,
      mark,
      `-f -P ${it.agentPid} ${mark}`,
      `-f -u $(id -u) -U $(id -u) -G $(id -g) ${mark}`,
      `-f -g 0 ${mark}`,
      `-f -t - ${mark}`,
      `-F ${pidfile} -f ${mark}`,
      `-af ${mark}`,
    ];
    const numbers = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(([, pid]) => Number(pid)).sort();
    const seen = new Set<string>();
    for (const args of table) {
      const system = await it.run(`/usr/bin/pkill -0 -l ${args}`);
      const ours = await it.run(`${AGENT_PARENT_VARIABLE}=${last} pkill -TERM ${args}`);
      const expected = numbers(system.out, /^kill -0 (\d+)$/gm);
      expect({ args, pids: numbers(ours.err, /^ {2}(\d+) /gm) }).toEqual({ args, pids: expected });
      expect({ args, ran: ours.out.startsWith('RAN') }).toEqual({ args, ran: expected.length === 0 });
      seen.add(expected.join());
    }
    // The table tells them apart: all, none, and several choices in between.
    expect(seen.size).toBeGreaterThan(5);
    expect([...seen]).toContain([first, second, upper, last].sort().join());
  });
});

// The branch of the script for Linux, with stand-ins on this system.
describe('on Linux', () => {
  /** pgrep finds `found`, and with -n first of all the script that asks. */
  function linux() {
    const [asked, found] = [join(scratch, 'asked'), join(scratch, 'found')];
    writeFileSync(found, '');
    const own = { ASKED: asked, FOUND: found };
    return {
      it: session({ system: linuxPrograms, own }),
      asked: () => readFileSync(asked, 'utf8').trimEnd().split('\n'),
      finds: (...pids: number[]) => writeFileSync(found, pids.map((pid) => `${pid}\n`).join('')),
    };
  }

  test('pgrep gets the arguments of pkill, less the signal and what only pkill knows', async () => {
    const { it } = linux();
    const table: [string, string][] = [
      ['-f vite', '-f vite'],
      ['-9 -f vite', '-f vite'],
      ['-f vite -SIGKILL', '-f vite'],
      ['vite -f -n -u 501', 'vite -f -n -u 501'],
      ['-ef vite', '-f vite'],
      ['-c -x vite', '-x vite'],
      ['-q 3 -fu501 vite', '-f -u 501 vite'],
      ['--signal TERM --full vite', '--full vite'],
      ['--signal=9 --euid 501 --parent=7 vite', '--euid=501 --parent=7 vite'],
      ['--echo --newest --exact vite', '--newest --exact vite'],
      ['-O 60 -r Z -s 0 -A vite', '-O 60 -r Z -s 0 -A vite'],
      ['-RTMIN+1 -f -- -vite -9', '-f -- -vite -9'],
    ];
    const file = (kind: string, row: number) => join(scratch, `${kind}-${row}`);
    // At the same time: nothing here looks at the processes there are.
    const all = table.map(([args], row) => `ASKED='${file('asked', row)}' pkill ${args} >'${file('out', row)}' &`);
    expect(await it.run(`${all.join(' ')} wait`)).toEqual({ code: 0, out: '', err: '' });
    for (const [row, [args, pgrep]] of table.entries()) {
      expect(readFileSync(file('asked', row), 'utf8')).toBe(`${pgrep}\n`);
      expect(readFileSync(file('out', row), 'utf8')).toBe(`RAN pkill ${args}\n`);
    }
  });

  test('an option it does not know, or one shortened: nothing is signalled', async () => {
    const { it } = linux();
    for (const option of ['-H', '-l', '--require-handler', '--ful', '--signal'])
      expect(await it.run(`pkill ${option}`)).toMatchObject({
        code: 1,
        out: '',
        err: expect.stringContaining('cannot be told'),
      });
  });

  test('when the newest is this script itself, all that can be it are looked at', async () => {
    const { it, asked, finds } = linux();
    const [own, other] = [await it.start(), it.startOther()];
    for (const newest of ['-fn', '--newest -f']) {
      finds(own);
      expect((await it.run(`NEWEST=yes pkill ${newest} x`)).out).toBe(`RAN pkill ${newest} x\n`);
      finds(own, other);
      const { code, err } = await it.run(`NEWEST=yes pkill ${newest} x`);
      expect(code).toBe(1);
      expect(err).toContain(`\n  ${other} `);
    }
    expect(asked().slice(0, 2)).toEqual(['-f -n x', '-f x']);
  });

  test('killall has no dry run there: nothing is signalled, and it names pkill', async () => {
    const { it } = linux();
    expect(await it.run('killall vite')).toMatchObject({
      code: 1,
      out: '',
      err: expect.stringContaining('Use pkill -x <name>'),
    });
  });
});

describe('without what it needs, it signals nobody', () => {
  test.each(['ps', 'awk', 'pgrep', 'uname'])('%s fails', async (name) => {
    const it = session({ system: join(shared, `without-${name}`) });
    await it.start();
    expect(await it.run(`pkill -f ${it.mark}`)).toMatchObject({
      code: 1,
      out: '',
      err: expect.stringContaining('nothing was signalled'),
    });
  });
});

describe('killGuard', () => {
  let warnings: string[];
  let log: Logger;
  beforeEach(() => {
    warnings = [];
    log = createLogger('warn', (line) => void warnings.push(line));
  });

  test('puts both programs first on the PATH, and names this process', () => {
    const state = join(scratch, 'state');
    const bin = join(state, 'guards/bin');
    expect(killGuard({ PATH: '/opt/homebrew/bin:/usr/bin' }, log, state)).toEqual({
      PATH: `${bin}:/opt/homebrew/bin:/usr/bin`,
      [AGENT_PARENT_VARIABLE]: String(process.pid),
    });
    expect(killGuard({}, log, state).PATH).toBe(`${bin}:/usr/bin:/bin:/usr/sbin:/sbin`);
    expect(readdirSync(bin).sort()).toEqual(['killall', 'pkill']);
    for (const name of ['pkill', 'killall']) expect(statSync(join(bin, name)).mode & 0o777).toBe(0o700);
    expect(warnings).toEqual([]);
  });

  test('writes them again when they are gone, changed or cannot be run', () => {
    const state = join(scratch, 'state');
    const file = join(state, 'guards/bin/pkill');
    killGuard({}, log, state);
    const [content, { ino }] = [readFileSync(file, 'utf8'), statSync(file)];
    killGuard({}, log, state);
    expect(statSync(file).ino).toBe(ino);
    for (const damage of [() => rmSync(file), () => writeFileSync(file, '#!/bin/sh\n'), () => chmodSync(file, 0o600)]) {
      damage();
      killGuard({}, log, state);
      expect(readFileSync(file, 'utf8')).toBe(content);
      expect(statSync(file).mode & 0o777).toBe(0o700);
    }
  });

  test('without them the session starts all the same, with a warning', () => {
    const elsewhere = join(scratch, 'elsewhere');
    mkdirSync(elsewhere);
    const linked = join(scratch, 'linked');
    mkdirSync(linked);
    symlinkSync(elsewhere, join(linked, 'guards'));
    const file = join(scratch, 'file');
    writeFileSync(file, '');
    for (const state of [linked, file, join(scratch, 'a:b')])
      expect(killGuard({ PATH: '/bin' }, log, state)).toEqual({});
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain('pkill and killall of this session are not guarded');
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(existsSync(join(scratch, 'a:b'))).toBe(false);
    expect(killGuard({ PATH: '/bin' }, log, undefined)).toEqual({});
    expect(warnings).toHaveLength(3);
  });
});
