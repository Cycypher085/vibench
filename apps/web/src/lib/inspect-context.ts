import type { ContextRow } from '@vibench/http';
export const briefTitle = 'Router 启动简报';

// The raw tab contains the allowed fields, never the transport envelope or text derived for previews.
function identifiers({ sid, key, at, kind, toolId, tool }: ContextRow) {
  return { sid, key, at, kind, toolId, tool };
}
export function rawFields(row: ContextRow) {
  const { source, turn, state, omitted, failed, text } = row;
  return JSON.stringify({ ...identifiers(row), source, turn, state, omitted, failed, text }, null, 2);
}
export function fieldHits(row: ContextRow, query: string) {
  const out: number[] = [];
  if (!query) return out;
  const fields = JSON.stringify(identifiers(row), null, 2);
  for (const m of fields.matchAll(/: "((?:[^"\\]|\\.)*)"/g)) {
    const s = m[1]!;
    for (let i = s.indexOf(query); i >= 0; i = s.indexOf(query, i + query.length)) out.push(m.index + 3 + i);
  }
  return out;
}
export const titles = {
  input: '批次输入',
  call: '调用参数',
  result: '返回内容',
  text: '助手消息',
  event: '运行事件',
  compact: '压缩',
  clear: '清空',
  system: '启动指令',
  retry: '重试',
};
export const sources = {
  native: '原生事件',
  copy: '会话副本',
  launch: '启动快照',
  attempt: '发送尝试',
  thread: 'Thread',
};
export const heading = /^#{1,6}\s/;
export function direction(k: ContextRow['kind']) {
  return ['system', 'input', 'retry', 'result'].includes(k)
    ? '↙ 输入'
    : ['text', 'call'].includes(k)
      ? '↗ 输出'
      : '运行事件';
}
export function foldRanges(lines: string[]) {
  const ranges = new Map<number, number>(),
    stack: number[] = [];
  let section = -1;
  lines.forEach((line, i) => {
    if (heading.test(line)) {
      if (section >= 0 && section < i - 1) ranges.set(section, i - 1);
      section = i;
    }
    if (/[\[{]\s*$/.test(line)) stack.push(i);
    if (/^\s*[\]}],?\s*$/.test(line)) {
      const start = stack.pop();
      if (start !== undefined && start < i - 1) ranges.set(start, i);
    }
  });
  if (section >= 0 && section < lines.length - 1) ranges.set(section, lines.length - 1);
  return ranges;
}
export function adjacent<T extends { key: string; kind: string; pair?: string; sid?: string }>(rows: T[], selected: T) {
  const calls = rows.filter((x) => x.kind === 'call');
  const i = calls.findIndex(
    (x) => x.sid === selected.sid && x.key === (selected.kind === 'result' ? selected.pair : selected.key),
  );
  return { prev: calls[i - 1], next: i < 0 ? undefined : calls[i + 1] };
}
export const stamp = (at: string) => (at ? new Date(at).toLocaleTimeString('zh-CN', { hour12: false }) : '');
export const ref = (r: ContextRow) => r.sid + ':' + r.key;
