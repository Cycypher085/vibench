// 用法：pnpm tsx run.ts <场景名> [--hold 秒数]
// 场景定义见下方 SCENARIOS，每个场景对应 PRD 第 10 节的一个待验证技术点
import { ensureSandboxRepo, runSession, type RunConfig } from './lib/harness.ts';
import { summarize } from './lib/summarize.ts';

import { join } from 'node:path';

const SANDBOX = process.env.VIBENCH_SANDBOX;
if (!SANDBOX) throw new Error('请设置 VIBENCH_SANDBOX 为沙盒仓库的路径');

const ASK_PROMPT =
  '在做任何事之前，先用 AskUserQuestion 工具问我两个问题：1）函数命名用 camelCase 还是 snake_case；2）是否需要加单元测试。拿到回答后，用一句话复述我的选择，然后结束，不要修改任何文件。';
const PLAN_TASK = '给 add.js 增加一个 subtract 函数，并在 README.md 里补充说明。';

const base: Omit<RunConfig, 'name' | 'prompt'> = {
  cwd: SANDBOX,
  permissionMode: 'bypassPermissions',
  useCanUseTool: true,
  usePreToolUseHook: true,
  holdSeconds: 0,
  rejectFirstPlan: false,
  settingSources: [],
  model: 'claude-sonnet-5',
  maxTurns: 40,
};

const SCENARIOS: Record<string, RunConfig> = {
  // T1：最大权限下，提问是否仍交给回调
  't1-ask-bypass': { ...base, name: 't1-ask-bypass', prompt: ASK_PROMPT },
  // T1 对照组：默认权限模式
  't1-ask-default': { ...base, name: 't1-ask-default', prompt: ASK_PROMPT, permissionMode: 'default' },
  // T1 备选拦截方式：不传回调，只靠 PreToolUse hook
  't1-ask-bypass-hook-only': { ...base, name: 't1-ask-bypass-hook-only', prompt: ASK_PROMPT, useCanUseTool: false },
  // T2 + T1 + T3：最大权限下发送 /plan 前缀，观察是否进入 plan mode、退出时是否交给回调、plan 文件在哪
  't2-slash-plan-bypass': {
    ...base,
    name: 't2-slash-plan-bypass',
    prompt: `/plan ${PLAN_TASK}`,
    rejectFirstPlan: true,
  },
  // T2：加载用户设置后 /plan 是否可用
  't2-slash-plan-user-settings': {
    ...base,
    name: 't2-slash-plan-user-settings',
    prompt: `/plan ${PLAN_TASK}`,
    settingSources: ['user', 'project', 'local'],
    maxTurns: 3,
  },
  // T2 备选：用 SDK 的 plan 权限模式启动
  't2-plan-mode-option': {
    ...base,
    name: 't2-plan-mode-option',
    prompt: PLAN_TASK,
    permissionMode: 'plan',
    rejectFirstPlan: true,
  },
  // T2 后续：批准 plan 时切到最大权限，确认执行阶段不再逐个工具询问
  't2-plan-then-bypass': {
    ...base,
    name: 't2-plan-then-bypass',
    prompt: PLAN_TASK,
    permissionMode: 'plan',
    modeAfterPlan: 'bypassPermissions',
    rejectFirstPlan: true,
  },
  // T3 第二种来源：用户明确要求把 plan 写到指定文件
  't3-plan-to-file': {
    ...base,
    name: 't3-plan-to-file',
    prompt: `先不要改代码。为下面的任务写一份实现计划，保存到 docs/plan-subtract.md，写完后停下来等我确认。任务：${PLAN_TASK}`,
  },
  // 贴近真实环境：加载用户自己的 Claude Code 设置
  't1-ask-bypass-user-settings': {
    ...base,
    name: 't1-ask-bypass-user-settings',
    prompt: ASK_PROMPT,
    settingSources: ['user', 'project', 'local'],
  },
  // T5：回调长时间挂起
  't5-hold': { ...base, name: 't5-hold', prompt: ASK_PROMPT },
};

function parseArgs(argv: string[]) {
  const [scenarioName, ...rest] = argv;
  const holdIndex = rest.indexOf('--hold');
  const holdSeconds = holdIndex >= 0 ? Number(rest[holdIndex + 1]) : 0;
  return { scenarioName, holdSeconds };
}

async function main() {
  const { scenarioName, holdSeconds } = parseArgs(process.argv.slice(2));
  const scenario = SCENARIOS[scenarioName];
  if (!scenario) {
    console.error(`未知场景。可选：${Object.keys(SCENARIOS).join(', ')}`);
    process.exit(2);
  }
  const name = holdSeconds > 0 ? `${scenario.name}-${holdSeconds}s` : scenario.name;
  // 每个场景用自己的沙盒仓库，并发运行时互不影响
  const cwd = join(scenario.cwd, name);
  ensureSandboxRepo(cwd);
  const logFile = await runSession({ ...scenario, name, holdSeconds, cwd });
  console.log(summarize(logFile));
  console.log(`\n完整日志：${logFile}`);
}

main();
