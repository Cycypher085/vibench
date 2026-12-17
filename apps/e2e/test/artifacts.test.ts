import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archivePlans } from '../src/transcript.ts';

// claude in plan mode writes its plan to <claude dir>/plans/, outside the throwaway repository. A run
// moves the plans its sessions wrote into its log directory, next to their records, so that none of
// them stays among the user's own plans. No claude runs here.

let dir: string;
let claudeDir: string;
let records: string;
let dest: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vibench-artifacts-'));
  claudeDir = join(dir, 'claude');
  records = join(dir, 'logs', 'transcripts');
  dest = join(dir, 'logs', 'plans');
  mkdirSync(join(claudeDir, 'plans'), { recursive: true });
  mkdirSync(join(records, '-tmp-run-repos-s5'), { recursive: true });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function plan(name: string, text = `# ${name}\n`): string {
  const path = join(claudeDir, 'plans', name);
  writeFileSync(path, text);
  return path;
}

function record(entries: unknown[]): void {
  const lines = entries.map((entry) => JSON.stringify(entry)).join('\n');
  writeFileSync(join(records, '-tmp-run-repos-s5', 'aaaa.jsonl'), lines);
}

const toolUse = (name: string, input: Record<string, unknown>) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id: `toolu_${name}`, name, input }] },
});

describe('收尾时移走 claude 写的 plan 文件', () => {
  it('记录里写过、改过的 plan 文件移到日志目录，内容不变', () => {
    const written = plan('vibench-s5-woolly-journal.md', '# 第一版\n');
    record([toolUse('Write', { file_path: written, content: '# 第一版\n' }), toolUse('Edit', { file_path: written })]);

    expect(archivePlans(records, dest, claudeDir)).toEqual([written]);

    expect(existsSync(written)).toBe(false);
    expect(readFileSync(join(dest, 'vibench-s5-woolly-journal.md'), 'utf8')).toBe('# 第一版\n');
  });

  it('记录里没有提到的 plan 文件不动：那是用户自己的', () => {
    const mine = plan('users-own-plan.md');
    record([toolUse('Read', { file_path: '/tmp/run/repos/s5/add.js' })]);

    expect(archivePlans(records, dest, claudeDir)).toEqual([]);
    expect(existsSync(mine)).toBe(true);
  });

  it('提到了但已经不在的，跳过', () => {
    record([toolUse('Write', { file_path: join(claudeDir, 'plans', 'gone.md') })]);

    expect(archivePlans(records, dest, claudeDir)).toEqual([]);
  });

  it('没有记录时什么都不做', () => {
    rmSync(records, { recursive: true, force: true });

    expect(archivePlans(records, dest, claudeDir)).toEqual([]);
  });
});
