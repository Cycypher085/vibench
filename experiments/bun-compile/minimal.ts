// 验证：用 TypeScript SDK 写 Dispatcher，再用 bun build --compile 打成单个二进制。
// 用法见 README.md。只验证“打包后能否正常驱动一次带提问的会话”。
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';

const cwd = process.argv[2];
const executable = process.argv[3];

let finish: () => void = () => {};
const finished = new Promise<void>((resolve) => (finish = resolve));

async function* input(): AsyncGenerator<SDKUserMessage> {
  yield {
    type: 'user',
    message: {
      role: 'user',
      content: '先用 AskUserQuestion 工具问我函数命名用 camelCase 还是 snake_case，拿到回答后用一句话复述，然后结束。',
    },
    parent_tool_use_id: null,
    session_id: '',
  } as SDKUserMessage;
  await finished;
}

async function main() {
  let asked = false;
  const session = query({
    prompt: input(),
    options: {
      cwd,
      model: 'claude-sonnet-5',
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true,
      settingSources: [],
      pathToClaudeCodeExecutable: executable,
      canUseTool: async (toolName, toolInput: any) => {
        if (toolName !== 'AskUserQuestion') return { behavior: 'allow', updatedInput: toolInput };
        asked = true;
        const answers = { [toolInput.questions[0].question]: toolInput.questions[0].options[0].label };
        return { behavior: 'allow', updatedInput: { ...toolInput, answers } };
      },
    },
  });
  for await (const message of session) {
    if (message.type !== 'result') continue;
    console.log(`asked=${asked} subtype=${message.subtype}`);
    console.log(message.subtype === 'success' ? message.result : '');
    break;
  }
  finish();
}

main().catch((error) => {
  console.error('FAILED', error);
  process.exit(1);
});
