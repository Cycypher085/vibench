import { afterEach, expect, it } from 'bun:test';
import { chmodSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capturePaneSize } from '../src/herdr/pane-size.ts';
import { HerdrTerminal } from '../src/herdr/terminal.ts';

function fixture(after = '44 124', samePane = true) {
  const calls: { file: string; args: string[] }[] = [];
  let infoCalls = 0,
    sizeCalls = 0;
  const run = async (file: string, args: string[]) => {
    calls.push({ file, args });
    if (file === '/test/herdr')
      return JSON.stringify({ result: { process_info: { shell_pid: ++infoCalls === 1 || samePane ? 42 : 43 } } });
    if (file === '/bin/ps') return 'ttys099\n';
    if (args.at(-1) === 'size') return ++sizeCalls === 1 ? '44 123' : after;
    return '';
  };
  return { calls, run };
}

it('修复 herdr 在 release 后将 Agent PTY 多恢复一列的问题，保留原行数', async () => {
  const s = fixture();
  const restore = await capturePaneSize('/test/herdr', 'isolated', 'w1:p2', {}, s.run);
  expect(s.calls).toHaveLength(3);
  await restore!();
  expect(s.calls.at(-1)).toEqual({ file: '/bin/stty', args: ['-f', '/dev/ttys099', 'cols', '123', 'rows', '44'] });
  expect(s.calls[0]!.args).toEqual(['--session', 'isolated', 'pane', 'process-info', '--pane', 'w1:p2']);
});

for (const after of ['44 123', '20 62', '45 124', '44 130'])
  it(`不覆盖 herdr 已正确恢复或其他客户端改变的尺寸 ${after}`, async () => {
    const s = fixture(after);
    const restore = await capturePaneSize('/test/herdr', undefined, 'w1:p2', {}, s.run);
    await restore!();
    expect(s.calls.some((c) => c.args.includes('cols'))).toBe(false);
  });

it('pane 的 shell 已替换时不碰旧 TTY', async () => {
  const s = fixture('44 124', false);
  const restore = await capturePaneSize('/test/herdr', undefined, 'w1:p2', {}, s.run);
  await restore!();
  expect(s.calls.filter((c) => c.file === '/bin/stty')).toHaveLength(1);
});

it('没有 shell 的 pane 不猜 TTY，拒绝无法核对的 TTY 名称', async () => {
  expect(
    await capturePaneSize('/test/herdr', undefined, 'p', {}, async () =>
      JSON.stringify({ result: { process_info: { shell_pid: null } } }),
    ),
  ).toBeUndefined();
  const run = async (file: string) =>
    file === '/test/herdr' ? JSON.stringify({ result: { process_info: { shell_pid: 42 } } }) : '??';
  await expect(capturePaneSize('/test/herdr', undefined, 'p', {}, run)).rejects.toThrow('invalid herdr pane TTY');
});

const cleanup: (() => unknown | Promise<unknown>)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});
for (const reason of ['detached', 'terminal attach taken over'])
  it(`control 退出后才补偿，且只补偿主动释放：${reason}`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vb-release-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'herdr');
    copyFileSync(join(import.meta.dirname, 'support/fake-herdr-cli.ts'), path);
    chmodSync(path, 0o755);
    const events: string[] = [];
    const terminal = new HerdrTerminal({
      herdrPath: path,
      env: { ...process.env, FAKE_HERDR_DIR: dir },
      payload: { paneId: 'pane', streamId: 'stream', takeover: false, cols: 62, rows: 20 },
      captureSize: async () => {
        events.push('capture');
        return async () => {
          expect(Bun.spawnSync(['/bin/kill', '-0', String(terminal.pid)]).exitCode).not.toBe(0);
          events.push('restore');
        };
      },
      onFrame() {
        events.push('frame');
      },
      onClosed() {
        events.push('closed');
      },
    });
    cleanup.push(() => terminal.close());
    await terminal.open();
    expect(events.slice(0, 2)).toEqual(['capture', 'frame']);
    if (reason !== 'detached') {
      process.kill(terminal.pid, 'SIGUSR1');
      const deadline = Date.now() + 3000;
      while (!events.includes('closed') && Date.now() < deadline) await Bun.sleep(5);
      expect(events).toContain('closed');
    }
    await terminal.close();
    expect(events).toEqual(
      reason === 'detached' ? ['capture', 'frame', 'closed', 'restore'] : ['capture', 'frame', 'closed'],
    );
  });
