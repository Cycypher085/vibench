import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';
import { FINISH_REPORT, executionValues } from '../src/blocks/execution.ts';
import { EXECUTE_PROMPT_DEFAULT } from '../src/defaults/execute.ts';
import { renderPrompt } from '../src/render.ts';

// 执行 plan 的新会话的第一条消息：默认的「执行」提示词按 executionValues 渲染，开头与终端里
// "Yes, clear context and bypass permissions" 生成的第一条消息逐字相同，之后只多一个空行和 Vibench 加的
// FINISH_REPORT（结尾交代验了什么）。录音是 Claude Code 自己的输出，是外部依据。

interface FirstMessageFixture {
  /** The first message of the session the terminal started, word for word. */
  content: string;
  /** The plan, as the record keeps it next to the message. */
  planContent: string;
}

const recorded = () =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, 'fixtures/clear-context-first-message.json'), 'utf8'),
  ) as FirstMessageFixture;

const ISSUE = { id: 'iss_01EXAMPLE', number: 12, title: '{{plan}} 标题' };

describe('执行：新会话的第一条消息', () => {
  it('开头是终端里 "clear context and bypass permissions" 生成的第一条消息，逐字相同，其后只有空行和结尾要交代的那一段', () => {
    const { content, planContent } = recorded();
    const transcript = content.slice(content.lastIndexOf('at: ') + 'at: '.length);
    expect(transcript).toBe(
      '/Users/demo1/.claude/projects/-Users-demo1-Code-recipe-box/00000000-0000-4000-8000-000000000025.jsonl',
    );

    expect(renderPrompt(EXECUTE_PROMPT_DEFAULT, executionValues(ISSUE, planContent, transcript))).toBe(`${content}\n\n${FINISH_REPORT}`);
  });

  it('不知道规划会话的记录在哪里时（旧的 Dispatcher 没有上报），省略记录那一句和它前面的空行，结尾那一段照样在', () => {
    const { content, planContent } = recorded();
    expect(renderPrompt(EXECUTE_PROMPT_DEFAULT, executionValues(ISSUE, planContent, null))).toBe(
      `${content.slice(0, content.lastIndexOf('\n\nIf you need specific details'))}\n\n${FINISH_REPORT}`,
    );
  });

  it('plan 原样代入，里面的 {{变量}} 不再渲染', () => {
    const plan = '  # Plan\n{{issueTitle}}\n\n';
    expect(renderPrompt(EXECUTE_PROMPT_DEFAULT, executionValues(ISSUE, plan, null))).toBe(`Implement the following plan:\n\n${plan}\n\n${FINISH_REPORT}`);
  });
});
