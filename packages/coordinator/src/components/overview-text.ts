import type { OverviewCard, OverviewText } from '../types.ts';
type Task = { n: number; title: string };
type Line = OverviewCard['lines'][number];
type Source = { line: number; name: string };
type Row = Line['rows'][number] & { line: number; ranges: number[] };
type Parsed = { lines: (Omit<Line, 'rows'> & { rows: Row[] })[]; unknown: { n: number; line: number }[] };
const empty = (text: string): OverviewText => ({ text, refs: [] });
const trim = (text: string) => text.replace(/^[\s:：、,，·—–-]+/u, '').trim();
function split(text: string) {
  return text.split(/\r?\n/).flatMap((raw, i) => {
    const s = raw.replaceAll('\t', '    ');
    const prefix = s.match(/^[\s│├└─┬┌┼┃╰╭]+/u)?.[0] ?? '';
    const heading = /^#+\s+/.test(s.slice(prefix.length));
    const body = s
      .slice(prefix.length)
      .replace(/^(?:(?:[-+*•·]|\d+[.)、]|#+)\s+|\[[ xX]\]\s*|[\p{Extended_Pictographic}⬜✅⏳\uFE0F]\s*)+/u, '')
      .trim();
    if (!body || /^(?:~~~|```)/.test(body)) return [];
    return [{ line: i + 1, indent: heading ? 0 : prefix.length, body }];
  });
}
const number = /^T(?:ask)?\s*-?\s*(\d+)(?![\da-z])/i;
function canonical(s: string) {
  return s.replace(/[Ｔｔ０-９－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/\*\*|[\[\]]/g, '');
}
function leading(body: string, tasks: readonly Task[], line: number, unknown: Parsed['unknown']) {
  let rest = canonical(body),
    matched = false;
  const ids: number[] = [],
    ranges: number[] = [];
  const result = () => ({ tasks: ids, ranges, line, ...empty(matched ? trim(rest) : body) });
  while (rest) {
    const m = number.exec(rest);
    if (!m) break;
    const n = Number(m[1]);
    const tail = rest.slice(m[0].length);
    const range = /^\s*[-–—~～]\s*(?:T\s*)?(\d+)/i.exec(tail);
    const task = tasks.find((t) => t.n === n);
    if (!task) {
      unknown.push({ n, line });
      break;
    }
    if (range) {
      const end = Number(range[1]);
      for (const t of tasks) if (t.n >= n && t.n <= end) ranges.push(t.n);
    } else ids.push(n);
    matched = true;
    rest = tail.slice(range?.[0].length ?? 0).replace(/^[\s,，、]+/, '');
    const description = trim(rest);
    if (task.title && description.startsWith(task.title)) {
      rest = trim(description.slice(task.title.length));
      break;
    }
    if (/^[:：]/.test(rest)) break;
  }
  return result();
}

export function parse(text: string, tasks: readonly Task[]): Parsed {
  const unknown: Parsed['unknown'] = [];
  const lines: Parsed['lines'] = [];
  const parts = split(text);
  const headers = parts.filter((p) => !number.test(canonical(p.body)));
  let depth = headers.reduce((min, p) => Math.min(min, p.indent), Infinity);
  if (headers.length && headers.filter((p) => p.indent === depth).length === 1 && headers[0]?.indent === depth) {
    const inner = headers.slice(1).reduce((min, p) => Math.min(min, p.indent), Infinity);
    if (
      inner < Infinity &&
      parts.some((p, i) => i > 0 && p.indent > inner) &&
      !number.test(canonical(parts[1]!.body))
    ) {
      parts.shift();
      depth = inner;
    }
  }
  let child = Infinity;
  for (const { body, line, indent } of parts) {
    const row = leading(body, tasks, line, unknown);
    const numbered = number.test(canonical(body));
    if (!numbered && indent <= depth) {
      const [name, ...description] = body.split(/[:：]|─{2,}/);
      const now = description.join(':').trim();
      lines.push({ name: name!.trim() || body, now: now ? empty(now) : null, rows: [] });
      child = Infinity;
      continue;
    }
    if (!lines.length) lines.push({ name: '', now: null, rows: [] });
    const group = lines.at(-1)!;
    const last = group.rows.at(-1);
    if (!numbered && last && indent > child) last.text = [last.text, body].filter(Boolean).join(' ');
    else {
      group.rows.push(row);
      if (indent > depth) child = Math.min(child, indent);
    }
  }
  return { lines, unknown };
}

export function check(parsed: Parsed, tasks: readonly Task[]) {
  const first = new Map<number, Source>();
  const duplicates: { n: number; first: Source; second: Source }[] = [];
  const explicit = new Set(parsed.lines.flatMap((l) => l.rows.flatMap((r) => r.tasks)));
  const inferred = new Map<number, Map<string, Row>>();
  for (const l of parsed.lines)
    for (const r of l.rows) {
      for (const segment of r.text.split(/[·/：:；;|]/).slice(1)) {
        const m = number.exec(canonical(segment.trim()));
        if (!m) continue;
        const n = Number(m[1]);
        if (!tasks.some((t) => t.n === n)) continue;
        const candidates = inferred.get(n) ?? new Map<string, Row>();
        candidates.set(l.name, r);
        inferred.set(n, candidates);
      }
    }
  const lines: Line[] = parsed.lines.map((l) => ({
    ...l,
    rows: l.rows.flatMap(({ line, ranges, tasks: ids, ...row }) => {
      const assigned = [...ids, ...ranges.filter((n) => !explicit.has(n))];
      const kept = assigned.filter((n) => {
        const prev = first.get(n),
          source = { line, name: l.name };
        if (!prev) {
          first.set(n, source);
          return true;
        }
        if (prev.name !== l.name) duplicates.push({ n, first: prev, second: source });
        return false;
      });
      return assigned.length && !kept.length ? [] : [{ ...row, tasks: kept }];
    }),
  }));
  for (const [n, candidates] of inferred) {
    if (first.has(n) || candidates.size !== 1) continue;
    const [name, row] = [...candidates][0]!;
    const group = lines.find((l) => l.name === name)!;
    const target = group.rows.find((r) => r.text === row.text);
    if (target) target.tasks.push(n);
    else group.rows.push({ ...empty(''), tasks: [n] });
    first.set(n, { line: row.line, name });
  }
  return { lines, duplicates, unknown: parsed.unknown, unplaced: tasks.map((t) => t.n).filter((n) => !first.has(n)) };
}

export function merge(previous: Line[], patch: Line[]): Line[] {
  const moved = new Set(patch.flatMap((l) => l.rows.flatMap((r) => r.tasks)));
  const lines = previous.map((l) => ({
    ...l,
    rows: l.rows.flatMap((r) => {
      const tasks = r.tasks.filter((n) => !moved.has(n));
      return tasks.length || !r.tasks.length ? [{ ...r, tasks }] : [];
    }),
  }));
  for (const l of patch) {
    const target = lines.find((old) => old.name === l.name);
    if (!target) lines.push({ ...l, rows: [...l.rows] });
    else {
      target.rows.push(...l.rows);
      if (l.now) target.now = l.now;
    }
  }
  return lines;
}
export function parseWaiting(text: string, tasks: readonly Task[]) {
  return split(text).map(({ body, line }) => {
    const r = leading(body, tasks, line, []);
    return { ...empty(r.text), tasks: [...new Set([...r.tasks, ...r.ranges])] };
  });
}
