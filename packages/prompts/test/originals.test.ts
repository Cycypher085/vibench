import { describe, expect, it } from '@vibench/test-kit';
import { REJECT_MESSAGE, permissionRejection } from '../src/blocks/claude-replies.ts';
import { USAGE_LIMIT_CONTINUE_PROMPT } from '../src/blocks/resume.ts';

// Sentences that are Claude Code's own words, written out once here as the evidence: the server's
// tests use the constants. Changing one of them means Claude Code changed it first.

const REJECTED =
  "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).";

describe('拒绝工具：终端里的原话（Claude Code 2.1.311）', () => {
  it('没说理由：停下等用户；中断时 claude 给正在运行的工具的结果也是这一句（2.1.283）', () => {
    expect(REJECT_MESSAGE).toBe(`${REJECTED} STOP what you are doing and wait for the user to tell you how to proceed.`);
    expect(permissionRejection(undefined)).toBe(REJECT_MESSAGE);
  });

  it('说了理由：理由原样接在下一行，首尾空白和换行都在', () => {
    const reason = '  \n先别写这个文件，\n换个目录。\t';
    expect(permissionRejection(reason)).toBe(`${REJECTED} To tell you how to proceed, the user said:\n${reason}`);
  });
});

describe('额度重置后继续', () => {
  it('Claude Code 自己发的那一句', () => {
    expect(USAGE_LIMIT_CONTINUE_PROMPT).toBe(
      'Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.',
    );
  });
});
