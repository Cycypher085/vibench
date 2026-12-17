import type { Issue, TurnEndItem, UsageLimitView } from './api/types.ts';

// What the web says about an issue waiting for Claude's usage limit to reset (PRD 2 of
// kb/plans/2026-10-20-usage-limit-auto-continue.md, the rules in kb/docs/server-api.md「额度用完之后」):
// Claude's own words, which window and when it resets, in local time with the date when it is not
// today, and what happens next. The server decides what happens; this only puts it into words.

export type UsageLimitNext =
  /** The server continues at continueAt: "约 17:01 自动继续". */
  | { kind: 'auto'; text: string }
  /** The continue the server set has not gone out two minutes after its time, e.g. the device is offline. */
  | { kind: 'overdue'; text: string }
  /** The server sent the continue and waits for its outcome. */
  | { kind: 'continuing'; text: string }
  /** Only the user's 继续 goes on, with the reason when there is one. */
  | { kind: 'manual'; text: string };

export interface UsageLimitDisplay {
  /** What Claude said, exactly as it came (the issue's errorText). */
  text: string | null;
  /** The window's name: 5 小时额度, 7 天额度, or the raw value. Null when not known. */
  window: string | null;
  /** When the limit resets, local: 17:00, or 10月22日 17:00 on another day. Null when not known. */
  resets: string | null;
  /** Both in one line, see limitFacts. */
  facts: string;
  next: UsageLimitNext;
}

/** The server checks every 30 s; past this the continue is late for a reason, not just on its way. */
const OVERDUE_MS = 2 * 60_000;

// kb/docs/glossary.md lists these and MANUAL_REASONS: a change goes there in the same commit.
const WINDOWS: Record<string, string> = { five_hour: '5 小时额度', seven_day: '7 天额度' };

const MANUAL_REASONS: Record<string, string> = {
  beyond_horizon: '重置在 24 小时以后',
  reset_unknown: '不知道重置时间',
  rearm_cap: '连续撞到额度',
  cancelled: '你取消了自动继续',
  halted: 'Claude 保护暂停期间不自动继续',
};

export function usageLimitDisplay(issue: Issue, now: number): UsageLimitDisplay {
  const wait = issue.run.session?.usageLimit ?? null;
  return {
    text: issue.run.errorText,
    window: usageWindowLabel(wait?.window),
    resets: wait?.resetsAt ? formatMoment(wait.resetsAt, now) : null,
    facts: limitFacts(wait ?? undefined, now),
    next: usageLimitNext(wait, now),
  };
}

/** What happens next while the issue waits for the limit; the card in 待你处理 and the push say it too. */
export function usageLimitNext(wait: UsageLimitView | null, now: number): UsageLimitNext {
  if (!wait) return { kind: 'manual', text: '需要手动继续' };
  if (wait.phase === 'continuing') return { kind: 'continuing', text: '正在继续…' };
  if (wait.continueAt === null) return { kind: 'manual', text: manualText(wait.manualReason) };
  if (now > Date.parse(wait.continueAt) + OVERDUE_MS)
    return { kind: 'overdue', text: '已过重置时间，等设备连上后继续' };
  return { kind: 'auto', text: autoText(wait.continueAt, now) };
}

/** "约 17:01 自动继续", with the date when it is not on the day of `reference`. */
export function autoText(continueAt: string, reference: number): string {
  return `约 ${formatMoment(continueAt, reference)} 自动继续`;
}

/** "需要手动继续：连续撞到额度"; just "需要手动继续" without a reason. */
export function manualText(reason: string | null | undefined): string {
  const said = manualReasonText(reason);
  return said ? `需要手动继续：${said}` : '需要手动继续';
}

export function manualReasonText(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return Object.hasOwn(MANUAL_REASONS, reason) ? MANUAL_REASONS[reason]! : reason;
}

export function usageWindowLabel(window: string | null | undefined): string | null {
  if (!window) return null;
  return Object.hasOwn(WINDOWS, window) ? WINDOWS[window]! : window;
}

/** One line for the register and the history: "5 小时额度 · 17:00 重置", or that the reset time is not known. */
export function limitFacts(limit: TurnEndItem['limit'], reference: number): string {
  const window = usageWindowLabel(limit?.window);
  const resets = limit?.resetsAt ? `${formatMoment(limit.resetsAt, reference)} 重置` : '不知道重置时间';
  return [window, resets].filter(Boolean).join(' · ');
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Local time, "17:00"; on another day than `reference` "10月22日 17:00". */
function formatMoment(iso: string, reference: number): string {
  const date = new Date(iso);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return date.toDateString() === new Date(reference).toDateString()
    ? time
    : `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}
