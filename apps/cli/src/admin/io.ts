// How the management commands talk to the person at the terminal. Questions are read from the terminal,
// a password without echo; without a terminal (a pipe, a test) each answer is the next line of standard
// input, so `printf '...' | vibench setup` works. Tests pass scripted answers instead (scriptedIO).
import { fstatSync } from 'node:fs';

export interface AdminIO {
  /** Standard output and standard error, as is. */
  out(text: string): void;
  err(text: string): void;
  /** A line typed at the terminal (or the next line of standard input), without its newline. */
  ask(question: string, options?: { secret?: boolean }): Promise<string>;
  /** Whether someone can answer: standard input is a terminal or has lines for us. */
  readonly interactive: boolean;
  /** Standard input is a real interactive terminal (TTY), or scripted in tests. */
  readonly tty?: boolean;
}

/** y/yes (any case) is yes; an empty answer takes `fallback`. */
export async function confirm(io: AdminIO, question: string, fallback = false): Promise<boolean> {
  const answer = (await io.ask(`${question} ${fallback ? '[Y/n]' : '[y/N]'} `)).trim().toLowerCase();
  if (!answer) return fallback;
  return answer === 'y' || answer === 'yes';
}

/**
 * Asks before a command that stops the Dispatcher (it ends every running session). `--yes` answers for the
 * person; without a terminal and without `--yes` the command stops here, so a script never stops it by accident.
 */
export async function confirmStop(io: AdminIO, what: string, yes: boolean): Promise<void> {
  const notice = `${what}：会停掉 Dispatcher，结束所有正在进行的会话，服务起来之后会话自动恢复。`;
  if (yes) return io.err(`${notice}\n`);
  if (!io.interactive) throw new Error(`${notice}没有终端可以确认，要继续就加 --yes`);
  io.err(`${notice}\n`);
  if (!(await confirm(io, '继续吗？'))) throw new Error('没有确认，什么都没有改');
}

/** The terminal, or standard input read line by line. */
export function terminalIO(): AdminIO {
  const tty = Boolean(process.stdin.isTTY);
  let lines: string[] | undefined;
  const nextLine = async () => {
    lines ??= (await Bun.stdin.text()).split(/\r?\n/);
    return lines.shift() ?? '';
  };
  return {
    out: (text) => void process.stdout.write(text),
    err: (text) => void process.stderr.write(text),
    interactive: tty || answersPiped(),
    tty,
    ask: async (question, options = {}) => {
      if (tty && options.secret) return readSecret(question);
      process.stderr.write(question);
      if (!tty) return nextLine();
      return readLine();
    },
  };
}

/** Standard input is a pipe or a file (answers given in advance), not /dev/null as under launchd. */
function answersPiped(): boolean {
  const stat = fstatSync(0);
  return stat.isFIFO() || stat.isFile();
}

/** One line from the terminal, echoed. */
function readLine(): Promise<string> {
  const { stdin } = process;
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((resolve) => {
    let typed = '';
    const onData = (chunk: string) => {
      typed += chunk;
      const end = typed.indexOf('\n');
      if (end < 0) return;
      stdin.off('data', onData);
      stdin.pause();
      resolve(typed.slice(0, end).replace(/\r$/, ''));
    };
    stdin.on('data', onData);
  });
}

/** One line from the terminal without echo (apps/server/src/cli/set-user.ts's askPassword). */
function readSecret(question: string): Promise<string> {
  const { stdin, stderr } = process;
  stdin.setRawMode(true);
  stderr.write(question);
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((resolve, reject) => {
    let typed = '';
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stderr.write('\n');
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          finish();
          return resolve(typed);
        }
        if (char === '\u0003') {
          finish();
          return reject(new Error('取消了'));
        }
        typed = char === '\u007f' ? typed.slice(0, -1) : typed + char;
      }
    };
    stdin.on('data', onData);
  });
}

/** For tests: answers in order (an exhausted script answers ''), output collected. */
export function scriptedIO(
  answers: string[] = [],
  options: { interactive?: boolean } = {},
): AdminIO & {
  stdout: string;
  stderr: string;
  asked: string[];
} {
  const io = {
    stdout: '',
    stderr: '',
    asked: [] as string[],
    interactive: options.interactive ?? true,
    tty: options.interactive ?? true,
    out: (text: string) => void (io.stdout += text),
    err: (text: string) => void (io.stderr += text),
    ask: async (question: string) => {
      io.asked.push(question);
      io.stderr += question;
      return answers.shift() ?? '';
    },
  };
  return io;
}
