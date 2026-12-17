// 读 claude 的原生会话记录（jsonl），列出每次工具调用的 tool_use 和 tool_result，
// 并按「停机前 / 停机中 / 停机后」归类。错误原话原样保留。
//
//   node analyze.ts <记录.jsonl> [--kill <ISO 时刻>] [--start <ISO 时刻>] [--out <前缀>]
//
// 输出 <前缀>.json 和 <前缀>.md；没给 --out 就打印 md。
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

interface Block {
  type: string;
  id?: string;
  name?: string;
  input?: unknown;
  text?: string;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
}
interface Line {
  type?: string;
  timestamp?: string;
  message?: { role?: string; content?: string | Block[] };
  toolUseResult?: unknown;
}

export interface Call {
  tool: string;
  toolUseId: string;
  at: string;
  input: unknown;
  resultAt: string | null;
  isError: boolean | null;
  result: string | null;
  phase: 'before' | 'during' | 'after' | 'unknown';
}
export interface Say {
  at: string;
  text: string;
  phase: Call['phase'];
}

function text(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part && typeof part === 'object' && 'text' in part
          ? String((part as { text: unknown }).text)
          : JSON.stringify(part),
      )
      .join('\n');
  }
  return JSON.stringify(content);
}

export function analyze(raw: string, kill?: string, start?: string): { calls: Call[]; says: Say[] } {
  const killMs = kill ? Date.parse(kill) : null;
  const startMs = start ? Date.parse(start) : null;
  const phase = (at: string): Call['phase'] => {
    if (killMs === null || startMs === null) return 'unknown';
    const t = Date.parse(at);
    return t < killMs ? 'before' : t < startMs ? 'during' : 'after';
  };
  const calls = new Map<string, Call>();
  const says: Say[] = [];
  for (const row of raw.split('\n')) {
    if (!row.trim()) continue;
    let line: Line;
    try {
      line = JSON.parse(row) as Line;
    } catch {
      continue;
    }
    const content = line.message?.content;
    if (!Array.isArray(content) || !line.timestamp) continue;
    for (const block of content) {
      if (block.type === 'tool_use' && block.id) {
        calls.set(block.id, {
          tool: block.name ?? '?',
          toolUseId: block.id,
          at: line.timestamp,
          input: block.input,
          resultAt: null,
          isError: null,
          result: null,
          phase: phase(line.timestamp),
        });
      } else if (block.type === 'tool_result' && block.tool_use_id) {
        const call = calls.get(block.tool_use_id);
        if (call) {
          call.resultAt = line.timestamp;
          call.isError = block.is_error ?? false;
          call.result = text(block.content);
        }
      } else if (block.type === 'text' && line.message?.role === 'assistant' && block.text?.trim()) {
        says.push({ at: line.timestamp, text: block.text, phase: phase(line.timestamp) });
      }
    }
  }
  return { calls: [...calls.values()], says };
}

const short = (value: unknown, max = 160) => {
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

export function toMarkdown(calls: Call[], says: Say[]): string {
  const out: string[] = ['# 工具调用（claude 原生记录）', ''];
  out.push('| 时刻 | 阶段 | 工具 | 参数 | 结果时刻 | 出错 | 结果 |', '|---|---|---|---|---|---|---|');
  for (const call of calls) {
    const mcp = call.tool.startsWith('mcp__');
    out.push(
      `| ${call.at.slice(11, 23)} | ${call.phase} | ${call.tool} | ${short(call.input, mcp ? 200 : 80).replace(/\|/g, '\\|')} | ${call.resultAt?.slice(11, 23) ?? '-'} | ${call.isError ?? '-'} | ${short(
        call.result ?? '',
        mcp ? 300 : 60,
      )
        .replace(/\|/g, '\\|')
        .replace(/\n/g, ' ')} |`,
    );
  }
  out.push('', '## MCP 工具调用的结果原文（出错的完整列出）', '');
  for (const call of calls.filter((c) => c.tool.startsWith('mcp__'))) {
    if (call.isError || call.phase === 'during') {
      out.push(
        `### ${call.at.slice(11, 23)} ${call.tool}（${call.phase}，出错=${call.isError}）`,
        '',
        '参数：',
        '',
        '```json',
        JSON.stringify(call.input),
        '```',
        '',
        '结果：',
        '',
        '```',
        call.result ?? '(无结果)',
        '```',
        '',
      );
    }
  }
  out.push('## claude 的文字回复', '');
  for (const say of says)
    out.push(`- ${say.at.slice(11, 23)} [${say.phase}] ${say.text.replace(/\n/g, ' ').slice(0, 600)}`);
  return `${out.join('\n')}\n`;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { kill: { type: 'string' }, start: { type: 'string' }, out: { type: 'string' } },
  });
  const file = positionals[0];
  if (!file) throw new Error('用法：node analyze.ts <记录.jsonl> [--kill ISO] [--start ISO] [--out 前缀]');
  const { calls, says } = analyze(readFileSync(file, 'utf8'), values.kill, values.start);
  if (values.out) {
    writeFileSync(`${values.out}.json`, JSON.stringify({ calls, says }, null, 2));
    writeFileSync(`${values.out}.md`, toMarkdown(calls, says));
  } else {
    console.log(toMarkdown(calls, says));
  }
}
