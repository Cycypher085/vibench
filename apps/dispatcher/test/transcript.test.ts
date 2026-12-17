import { describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { transcriptPath } from '../src/agents/claude/transcript.ts';

// session.started carries the path of claude's own record of the session. The server puts it in
// the first message of the session that executes a plan, the way the terminal does. The rule is
// H1 in kb/docs/claude-code-behavior.md; the real claude check asserts the file is there.

const ID = '00000000-0000-4000-8000-000000000004';

describe('claude 的会话记录在哪里', () => {
  it('配置目录默认是 ~/.claude，目录名是工作目录把字母和数字以外的字符都换成 -', () => {
    expect(transcriptPath('/Users/demo1/Code/vibench', ID, {})).toBe(
      `${homedir()}/.claude/projects/-Users-demo1-Code-vibench/${ID}.jsonl`,
    );
  });

  it('点、下划线、空格和非 ASCII 字符也换成 -', () => {
    expect(transcriptPath('/Users/me/Code/demo_shop v2/新.app', ID, {})).toBe(
      `${homedir()}/.claude/projects/-Users-me-Code-demo-shop-v2---app/${ID}.jsonl`,
    );
  });

  it('设了 CLAUDE_CONFIG_DIR 就在那里', () => {
    expect(transcriptPath('/tmp/x', ID, { CLAUDE_CONFIG_DIR: '/Users/me/.claude-work' })).toBe(
      `/Users/me/.claude-work/projects/-tmp-x/${ID}.jsonl`,
    );
  });

  it('CLAUDE_CONFIG_DIR 不是绝对路径时不知道在哪里，不上报', () => {
    expect(transcriptPath('/tmp/x', ID, { CLAUDE_CONFIG_DIR: 'claude-config' })).toBeUndefined();
  });
});
