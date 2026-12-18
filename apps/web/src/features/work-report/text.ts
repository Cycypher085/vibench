import { words } from '@vibench/work-report/words.ts';

// The words of the two readers (plan「自己看的和公开的」): the product's for the user, plain ones for the public.

export function wordsFor(pub: boolean) {
  const base = pub ? words.public : words.private;
  return {
    ...base,
    /** In a sentence after a number: 「31 个 AI Agent」「31 个 Worker」. */
    workers: pub ? 'AI Agent' : 'Worker',
    /** Joined to Chinese: 「做完 3 个任务」「做完 3 个 Task」. */
    taskIn: pub ? '任务' : ' Task',
  };
}
export type Words = ReturnType<typeof wordsFor>;

export const HEAD = 'Coordinator 工作报告';
export const HIDDEN_TASK = '未公开的任务';
export const STATUS: Record<string, string> = {
  todo: '待做',
  doing: '在做',
  submitted: '已交',
  done: '做完了',
  dropped: '不做了',
};
export const NO_WORK = '还没有可以回放的工作';
export const NO_WORK_HINT = 'Coordinator 派出第一个 Worker 之后，这里就有内容了。';

const pad = (n: number) => String(n).padStart(2, '0');

/** The clock of a local time (ms already shifted by the zone's offset). */
export function clockOf(local: number) {
  const m = Math.floor(local / 60_000 + 1e-6);
  return `${pad(Math.floor(m / 60) % 24)}:${pad(((m % 60) + 60) % 60)}`;
}

/** A duration in words: 「45 分钟」「2 小时」「1 小时 37 分」. */
export function dur(ms: number) {
  const x = Math.round(ms / 60_000);
  if (x < 1) return '不到 1 分钟';
  if (x < 60) return `${x} 分钟`;
  return x % 60 ? `${Math.floor(x / 60)} 小时 ${x % 60} 分` : `${x / 60} 小时`;
}
/** A space before a number, none before 「不到 1 分钟」. */
export const sp = (ms: number) => (Math.round(ms / 60_000) < 1 ? dur(ms) : ` ${dur(ms)}`);
export const hours = (minutes: number) => (minutes / 60).toFixed(1);

export function dayName(local: number) {
  const d = new Date(local);
  return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`;
}
export function dayShort(local: number) {
  const d = new Date(local);
  return `${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
}

export function escapeXml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
