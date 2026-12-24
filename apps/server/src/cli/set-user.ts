// Creates the user or replaces the password:  pnpm user:set <username>
// Gives the existing user another name too:   pnpm user:set <username> --rename
// Prints the user's name as a line of JSON:   pnpm user:set --show
// The password is asked for on the terminal, or read from standard input when piped (--show reads neither).
// While the Server runs, it makes the change over its owner socket, so every login's open streams close too;
// otherwise this process makes it under the owner lock.

import { text } from 'node:stream/consumers';
import { safeError } from '../relay/rpc.ts';
import { getUser, setUser } from './owner.ts';

const MIN_PASSWORD_LENGTH = 8;

async function main(): Promise<void> {
  const [username, option] = process.argv.slice(2);
  if (username === '--show' && !option) return console.log(JSON.stringify(await getUser(process.env)));
  if (!username || (option && option !== '--rename'))
    throw new Error('usage: pnpm user:set <username> [--rename] | --show');

  const password = process.stdin.isTTY ? await askPassword('Password: ') : firstLine(await text(process.stdin));
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`the password needs at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  await setUser(process.env, username, password, { rename: option === '--rename' });
  console.log(`Password set for ${username}. Existing logins were signed out.`);
}

function firstLine(input: string): string {
  return input.split(/\r?\n/)[0] ?? '';
}

/** Reads a line without showing it. */
function askPassword(prompt: string): Promise<string> {
  const { stdin, stdout } = process;
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');

  return new Promise((resolve, reject) => {
    let typed = '';
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          finish();
          return resolve(typed);
        }
        if (char === '\u0003') {
          finish();
          return reject(new Error('cancelled'));
        }
        typed = char === '\u007f' ? typed.slice(0, -1) : typed + char;
      }
    };
    stdin.on('data', onData);
  });
}

main().catch((error: unknown) => {
  const code = safeError(error);
  console.error(code === 'state_error' && error instanceof Error ? error.message : code);
  process.exit(1);
});
