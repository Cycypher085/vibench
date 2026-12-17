// 从一份运行日志里找出所有能得到 plan 文件路径的位置
// 用法：pnpm tsx lib/inspect-plan.ts logs/<name>.jsonl
import { readFileSync } from 'node:fs';
import type { LogEntry } from './harness.ts';

const PLAN_PATH = /[^\s"'`]*\.claude\/plans\/[^\s"'`\\]+\.md/g;

function contentBlocks(entry: LogEntry): any[] {
  const content = (entry.data as any)?.message?.content;
  return Array.isArray(content) ? content : [];
}

function report(entries: LogEntry[]) {
  for (const entry of entries) {
    if (entry.kind === 'canUseTool') {
      const { toolName, toolInput } = entry.data as any;
      if (toolName !== 'ExitPlanMode') continue;
      console.log(`[回调 ExitPlanMode] 参数字段：${Object.keys(toolInput).join(', ')}`);
      for (const [key, value] of Object.entries(toolInput)) {
        if (key !== 'plan') console.log(`    ${key} = ${JSON.stringify(value)}`);
      }
    }
    for (const block of contentBlocks(entry)) {
      if (block.type === 'tool_use' && ['Write', 'Edit'].includes(block.name)) {
        const path = block.input.file_path as string;
        if (path.endsWith('.md')) console.log(`[工具调用 ${block.name}] ${path}`);
      }
      if (block.type === 'tool_use' && block.name === 'ExitPlanMode') {
        console.log(`[工具调用 ExitPlanMode] 参数字段：${Object.keys(block.input).join(', ')}`);
      }
      if (block.type === 'tool_result') {
        const text = JSON.stringify(block.content);
        for (const match of text.match(PLAN_PATH) ?? []) console.log(`[工具结果] ${match}`);
      }
    }
    if (entry.kind === 'sdk.system' && (entry.data as any).subtype === 'status') {
      console.log(`[状态变化] permissionMode=${(entry.data as any).permissionMode}`);
    }
  }
}

const entries: LogEntry[] = readFileSync(process.argv[2], 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line));
report(entries);
