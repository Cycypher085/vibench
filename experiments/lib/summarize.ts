// 把 logs/<name>.jsonl 压成一屏能看完的摘要
import { readFileSync } from 'node:fs';
import type { LogEntry } from './harness.ts';

function short(value: unknown, max = 160) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!text) return '';
  return text.length > max ? text.slice(0, max) + '…' : text;
}

function describeContentBlock(block: any) {
  if (block.type === 'text') return `text: ${short(block.text)}`;
  if (block.type === 'tool_use') return `tool_use ${block.name}: ${short(block.input)}`;
  if (block.type === 'tool_result') return `tool_result: ${short(block.content)}`;
  return block.type;
}

function describeEntry(entry: LogEntry): string[] {
  const data = entry.data as any;
  if (entry.kind === 'sdk.system') {
    const detail =
      data.subtype === 'init' ? `permissionMode=${data.permissionMode} model=${data.model}` : short(data, 200);
    return [`system/${data.subtype} ${detail}`];
  }
  if (entry.kind === 'sdk.assistant' || entry.kind === 'sdk.user') {
    const content = data.message?.content;
    const blocks = Array.isArray(content) ? content : [{ type: 'text', text: String(content) }];
    const role = entry.kind.slice(4);
    return blocks.filter((b: any) => b.type !== 'thinking').map((b: any) => `${role} ${describeContentBlock(b)}`);
  }
  if (entry.kind === 'sdk.result') {
    return [
      `result/${data.subtype} turns=${data.num_turns} cost=$${data.total_cost_usd} stop=${data.stop_reason} :: ${short(data.result, 300)}`,
    ];
  }
  if (entry.kind === 'sdk.stream_event') return [];
  return [`>>> ${entry.kind} ${short(data, 400)}`];
}

export function summarize(logFile: string) {
  const entries: LogEntry[] = readFileSync(logFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const lines: string[] = [];
  for (const entry of entries) {
    for (const line of describeEntry(entry)) {
      lines.push(`[${(entry.t / 1000).toFixed(1).padStart(7)}s] ${line}`);
    }
  }
  return lines.join('\n');
}

if (process.argv[1]?.endsWith('summarize.ts')) {
  console.log(summarize(process.argv[2]));
}
