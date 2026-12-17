// 验证脚本共用的运行器：用 Agent SDK 启动一个会话，把所有消息和回调记录到 logs/<name>.jsonl
import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXPERIMENTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const LOGS_DIR = join(EXPERIMENTS_DIR, 'logs');

export type RunConfig = {
  name: string;
  prompt: string;
  cwd: string;
  permissionMode: Options['permissionMode'];
  useCanUseTool: boolean;
  usePreToolUseHook: boolean;
  // 回调里等待多少秒再返回，用来模拟用户很久之后才回答
  holdSeconds: number;
  // ExitPlanMode 第一次被请求时是否驳回（验证批注回传后重写 plan 的流程）
  rejectFirstPlan: boolean;
  settingSources: Options['settingSources'];
  // 批准 plan 时把会话切到哪个权限模式；不填则由 Claude Code 自己决定
  modeAfterPlan?: Options['permissionMode'];
  model?: string;
  maxTurns?: number;
};

export type LogEntry = { t: number; kind: string; data: unknown };

export function ensureSandboxRepo(cwd: string) {
  if (existsSync(join(cwd, '.git'))) return;
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, 'README.md'), '# sandbox\n\n一个用于验证的空项目。\n');
  writeFileSync(join(cwd, 'add.js'), 'export function add(a, b) {\n  return a + b;\n}\n');
  execFileSync('git', ['init', '-q'], { cwd });
  execFileSync('git', ['add', '.'], { cwd });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd });
}

function sleep(seconds: number) {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

function firstOptionAnswers(input: any) {
  const answers: Record<string, string> = {};
  for (const q of input.questions ?? []) {
    answers[q.question] = q.options?.[0]?.label ?? '无选项';
  }
  return answers;
}

export async function runSession(config: RunConfig) {
  mkdirSync(LOGS_DIR, { recursive: true });
  const logFile = join(LOGS_DIR, `${config.name}.jsonl`);
  writeFileSync(logFile, '');
  const startedAt = Date.now();
  const log = (kind: string, data: unknown) => {
    const entry: LogEntry = { t: Date.now() - startedAt, kind, data };
    appendFileSync(logFile, JSON.stringify(entry) + '\n');
  };
  log('config', config);

  let finish: () => void = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  async function* input(): AsyncGenerator<SDKUserMessage> {
    yield {
      type: 'user',
      message: { role: 'user', content: config.prompt },
      parent_tool_use_id: null,
      session_id: '',
    } as SDKUserMessage;
    await finished;
  }

  let planRequests = 0;
  const options: Options = {
    cwd: config.cwd,
    permissionMode: config.permissionMode,
    allowDangerouslySkipPermissions: [config.permissionMode, config.modeAfterPlan].includes('bypassPermissions'),
    settingSources: config.settingSources,
    model: config.model,
    maxTurns: config.maxTurns,
  };

  if (config.useCanUseTool) {
    options.canUseTool = async (toolName, toolInput) => {
      log('canUseTool', { toolName, toolInput });
      if (config.holdSeconds > 0) {
        await sleep(config.holdSeconds);
        log('canUseTool.released', { toolName, heldSeconds: config.holdSeconds });
      }
      if (toolName === 'AskUserQuestion') {
        const answers = firstOptionAnswers(toolInput);
        return { behavior: 'allow', updatedInput: { ...toolInput, answers } };
      }
      if (toolName === 'ExitPlanMode') {
        planRequests += 1;
        if (config.rejectFirstPlan && planRequests === 1) {
          return { behavior: 'deny', message: '请在 plan 末尾增加一节「验证方式」，然后重新提交。' };
        }
        if (config.modeAfterPlan) {
          return {
            behavior: 'allow',
            updatedInput: toolInput,
            updatedPermissions: [{ type: 'setMode', mode: config.modeAfterPlan, destination: 'session' }],
          };
        }
      }
      return { behavior: 'allow', updatedInput: toolInput };
    };
  }

  if (config.usePreToolUseHook) {
    options.hooks = {
      PreToolUse: [
        {
          matcher: 'AskUserQuestion|ExitPlanMode|EnterPlanMode',
          hooks: [
            async (hookInput) => {
              log('hook.PreToolUse', hookInput);
              return {};
            },
          ],
        },
      ],
    };
  }

  try {
    // 回合结束（result）不等于会话结束：后台任务完成后会话会自己开始下一个回合
    let backgroundTasks = 0;
    for await (const message of query({ prompt: input(), options })) {
      log(`sdk.${message.type}`, message);
      if (message.type === 'system' && (message as any).subtype === 'background_tasks_changed') {
        backgroundTasks = (message as any).tasks.length;
      }
      if (message.type === 'result' && backgroundTasks === 0) break;
    }
  } catch (error) {
    log('error', { message: String(error), stack: (error as Error)?.stack });
  } finally {
    finish();
  }
  log('end', { elapsedMs: Date.now() - startedAt });
  return logFile;
}
