import type { Model, MTask, ReportEvent } from './model.ts';
import { clockOf, dayName, dayShort, dur, HIDDEN_TASK, sp } from './text.ts';

// The sentences of the chart and the replay, for the reader the model was built for.

type Moment = Model['moments'][number];

export const clock = (M: Model, at: number) => clockOf(M.local(at));
export const multiDay = (M: Model) => M.dayNo(M.end) > 0;
/** The time with its day when the report spans several. */
export const stamp = (M: Model, at: number) =>
  multiDay(M) ? `${dayShort(M.local(at))} ${clock(M, at)}` : clock(M, at);

export function taskTitle(M: Model, n: number) {
  const title = M.task.get(n)?.title;
  return title || (M.pub ? HIDDEN_TASK : `T${n}`);
}
/**
 * A joined Task's card counts none of the stretch it shared (the total must not grow), yet the stretch
 * under it shows its length: say where that time went, so the two numbers do not read as a mistake.
 */
export function sharedText(M: Model, t: MTask) {
  const joined = t.segments.filter((s) => s.joined);
  const time = joined.reduce((x, s) => x + s.b - s.a, 0);
  if (Math.round(time / 60_000) < 1) return '';
  const others = [...new Set(joined.flatMap((s) => s.along))].sort((a, b) => a - b);
  const head = `另有 ${dur(time)}和`;
  if (!others.length) return `${head}别的工作在同一段里，没有重复算。`;
  if (others.length > 1)
    return M.pub
      ? `${head}另外 ${others.length} 个任务在同一段里，算在它们上面。`
      : `${head} ${others.map((n) => `T${n}`).join('、')} 在同一段里，算在它们上面。`;
  const n = others[0]!;
  if (!M.pub) return `${head} T${n} 在同一段里，算在 T${n} 上。`;
  const title = M.task.get(n)?.title;
  const name = title && title !== HIDDEN_TASK ? `「${title}」` : '一个未公开的任务';
  return `${head}${name}在同一段里，算在那个任务上。`;
}
export const who = (M: Model, w: number | null) => (w === null ? '' : (M.workers[w]?.label ?? ''));

/** 「1 月 2 日 09:41 – 1 月 3 日 16:40」, with the year on the chart. */
export function whenText(M: Model, { year = false }: { year?: boolean } = {}) {
  const from = M.local(M.begin);
  const y = year ? `${new Date(from).getUTCFullYear()} 年 ` : '';
  return multiDay(M)
    ? `${y}${dayName(from)} ${clock(M, M.begin)} – ${dayName(M.local(M.end))} ${clock(M, M.end)}`
    : `${y}${dayName(from)}  ${clock(M, M.begin)}–${clock(M, M.end)}`;
}

/** The page head's 「12 月 17 日 09:41 到 17:39」. */
export function spanText(M: Model) {
  return `${dayName(M.local(M.begin))} ${clock(M, M.begin)} 到 ${multiDay(M) ? `${dayName(M.local(M.end))} ` : ''}${clock(M, M.end)}`;
}

/** 「，交出 N 次提交」 only when all of the stretch's commits are known: one not known would make it too few. */
function awayCommits(m: Extract<Moment, { kind: 'away' }>) {
  return m.commits ? `，交出 ${m.commits} 次提交` : '';
}

export function awayLine(M: Model, m: Extract<Moment, { kind: 'away' }>) {
  return `这 ${dur(m.to - m.at)}${M.W.me}没说话，${m.workers} 个 ${M.W.worker} 干了 ${dur(m.workMinutes * 60_000)}的活${awayCommits(m)}`;
}

export function momentText(M: Model, m: Moment): { head: string; sub: string; ref: string | null } {
  const W = M.W;
  if (m.kind === 'peak') return { head: `${m.working} 个 ${W.worker} 同时在工作`, sub: '整段里最多的一刻', ref: null };
  if (m.kind === 'away')
    return {
      head: `${W.me}没说话的 ${dur(m.to - m.at)}里，${m.workers} 个 ${W.worker} 干了 ${dur(m.workMinutes * 60_000)}的活${awayCommits(m)}`,
      sub: `到 ${clock(M, m.to)}${m.finishedAt ? `，都在 ${clock(M, m.finishedAt)} 前做完` : ''}`,
      ref: null,
    };
  if (m.kind === 'longestWait')
    return {
      head: `等${W.me}最久的一个问题，等了 ${dur(m.to - m.at)}`,
      sub: `${clock(M, m.to)} 得到答复`,
      ref: M.pub ? null : `Q${m.question}`,
    };
  const art = M.arts.find((a) => a.n === m.artifact);
  return {
    head: `改得最多的一份文件，改到第 ${m.versions} 版`,
    sub: M.pub ? '' : (art?.title ?? ''),
    ref: M.pub ? null : `A${m.artifact}`,
  };
}

export function eventLine(M: Model, e: ReportEvent) {
  const W = M.W;
  const name = 'w' in e ? who(M, e.w) : '';
  const task = 'tasks' in e && e.tasks.length ? taskTitle(M, e.tasks[0]!) : '';
  switch (e.kind) {
    case 'start':
      return `${name} 开工${task ? `：${task}` : ''}`;
    case 'again':
      return `${name} 又接了活${task ? `：${task}` : ''}`;
    case 'back':
      return `${name} 交回，工作了${sp(e.took)}${e.arts ? `，交出 ${e.arts} 份文件` : ''}`;
    case 'commit':
      return M.pub || e.commits.length > 1 || !e.commits[0]!.title
        ? `${name} 交出 ${e.commits.length} 次提交`
        : `${name} 提交：${e.commits[0]!.title}`;
    case 'done':
      return `做完了：${taskTitle(M, e.task)}`;
    case 'dropped':
      return `不做了：${taskTitle(M, e.task)}`;
    case 'ask':
      return `问了${W.me} ${e.count} 个问题`;
    case 'answer':
      return `${W.me}回答了`;
    default:
      return e.w !== null ? `${W.me}直接告诉 ${name}` : `${W.me}发了一条消息`;
  }
}

/** What the commits block says of itself when it is not ready. */
export function commitNotice(M: Model) {
  if (M.commitState === 'loading') return '正在读提交';
  if (M.commitState === 'unavailable') return `现在读不到：${M.commitReason}`;
  return null;
}
