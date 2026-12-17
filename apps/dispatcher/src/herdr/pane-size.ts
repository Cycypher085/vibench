import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
type Run = (file: string, args: string[]) => Promise<string>;

/** Save the native PTY before control changes it. This is transport cleanup, not viewer sizing. */
export async function capturePaneSize(
  herdrPath: string,
  session: string | undefined,
  paneId: string,
  env: Record<string, string>,
  run: Run = async (file, args) => (await exec(file, args, { env, timeout: 2000, maxBuffer: 1024 * 1024 })).stdout,
): Promise<(() => Promise<void>) | undefined> {
  const args = [...(session ? ['--session', session] : []), 'pane', 'process-info', '--pane', paneId];
  const shellPid = async () => JSON.parse(await run(herdrPath, args)).result.process_info.shell_pid;
  const pid = await shellPid();
  if (pid == null) return;
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('invalid herdr pane shell PID');
  const tty = async () => (await run('/bin/ps', ['-o', 'tty=', '-p', String(pid)])).trim();
  const name = await tty();
  if (!/^ttys\d+$/.test(name)) throw new Error('invalid herdr pane TTY');
  const path = `/dev/${name}`;
  const size = async () => {
    const value = (await run('/bin/stty', ['-f', path, 'size'])).trim();
    if (!/^\d+\s+\d+$/.test(value)) throw new Error('invalid herdr pane PTY size');
    const [rows, cols] = value.split(/\s+/).map(Number) as [number, number];
    if (rows <= 0 || cols <= 0) throw new Error('invalid herdr pane PTY size');
    return { rows, cols };
  };
  const original = await size();
  return async () => {
    // A replaced pane or a different size belongs to somebody else; leave it alone.
    if ((await shellPid()) !== pid || (await tty()) !== name) return;
    const current = await size();
    // herdr 0.9.5 restores Agent panes to layout width, including its reserved column.
    // Do not override a correct restore or a concurrent client's smaller/larger terminal.
    if (current.rows === original.rows && current.cols === original.cols + 1)
      await run('/bin/stty', ['-f', path, 'cols', String(original.cols), 'rows', String(original.rows)]);
  };
}
