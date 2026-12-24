// Small programs the dispatcher writes into its state directory for its agents to run: the shell of claude's commands
// (priority.ts), and the stand-ins for pkill and killall (kill-guard.ts).
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const MODE = 0o700;

/**
 * The file `path` under `dir`, a program with this content. Written when it is missing or not what it should be, so a
 * session after somebody deleted it has it again. Undefined, and nothing touched, when that path is not really in `dir`.
 */
export function ownProgram(dir: string, path: string, content: string): string | undefined {
  const file = join(dir, path);
  if (!isWithin(dir, dirname(file))) return undefined;
  if (isWritten(file, content)) return file;
  mkdirSync(dirname(file), { recursive: true });
  // wx: a new file, never what a link of that name points to. The rename replaces a link at `file`, not its target.
  const written = `${file}.${randomUUID()}`;
  writeFileSync(written, content, { mode: MODE, flag: 'wx' });
  renameSync(written, file);
  return file;
}

function isWritten(file: string, content: string): boolean {
  const found = lstatSync(file, { throwIfNoEntry: false });
  return !!found?.isFile() && (found.mode & 0o777) === MODE && readFileSync(file, 'utf8') === content;
}

/** Whether `folder` is `dir` or below it on the disk as well: no `..` out of it, and `dir` and all below are no links. */
function isWithin(dir: string, folder: string): boolean {
  const names = relative(dir, folder).split('/');
  if (names[0] === '..') return false;
  let at = dir;
  for (const name of ['', ...names]) {
    at = join(at, name);
    const found = lstatSync(at, { throwIfNoEntry: false });
    if (!found) return true;
    if (!found.isDirectory()) return false;
  }
  return true;
}
