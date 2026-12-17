import type { AttentionReason, Category, Issue } from './api/types.ts';
import { displayStatus, needsReopen, inToMerge, workflowOptions, type WorkflowAction } from './workflow-state.ts';
import { attentionLabel, attentionTasks } from './attention.ts';
import { dayLabel, formatClock, formatSpan } from './format.ts';
import { sessionSpan } from './session-card.ts';
import { queuePlace } from './main-branch.ts';
import { issueSessions, sessionActivity } from './session-state.ts';
import { FAULT_TITLE, worktreeFault } from './worktree.ts';

// The header of the issue column (kb/docs/web/workbench.md「头部」), one line: on its left the
// block navigation, on its right ⓘ, the workflow plate and only what is to be done now; what can
// always be done goes behind 「⋯」. How it is laid out goes by the column's width (`headerLayout`).
// How the issue stands (`headerState`) is no longer in the header: Issue 信息's 会话 row says it
// (lib/issue-brief.ts `infoSession`).

/**
 * What stands out: 编辑 and 启动 a draft, ending as done when what waits can end the issue (确认通过 In
 * Review, 完成 otherwise: `acceptLabel`), 重新打开 an ended one.
 */
export type ShownAction = 'edit' | 'start' | 'accept' | 'reopen';
/**
 * What 「⋯」 holds: ending as done (确认通过 or 完成), 取消 Issue, 搁置 (only while something waits); on
 * a phone also 编辑 (`headerLayout`).
 */
export type MenuAction = Exclude<WorkflowAction, 'start' | 'reopen'> | 'shelve' | 'clear_sessions' | 'edit';

export interface HeaderActions {
  shown: ShownAction[];
  /** Empty: there is no 「⋯」. */
  menu: MenuAction[];
}

/**
 * By how the issue stands: a draft is edited or started, an ended one reopened. A started one
 * shows ending as done only when what waits is one that can end it (a verdict to confirm, 开发完成，
 * 等你看, merged with items to confirm: `attentionTasks`); otherwise, the agent having only stopped
 * (回合结束) among them, it goes in 「⋯」 with 取消 Issue, and 搁置 while something waits. Neither
 * while the worktree directory is missing (`workflowOptions`). A status the web does not know counts
 * as started and not over.
 */
export function headerActions(issue: Issue, categories: Category[] = []): HeaderActions {
  const available = workflowOptions(issue, categories).flatMap((o) => (o.action ? [o.action] : []));
  const menu = available.filter(
    (a): a is Exclude<WorkflowAction, 'start' | 'reopen'> => a !== 'start' && a !== 'reopen',
  );
  if (needsReopen(issue)) return { shown: ['reopen'], menu: [] };
  const clear: MenuAction[] = issueSessions(issue).length ? ['clear_sessions'] : [];
  if (issue.run.status === 'draft') return { shown: ['edit', 'start'], menu: [...menu, ...clear] };
  const reason = issue.run.attention?.reason;
  const accepts =
    menu.includes('accept') &&
    reason !== undefined &&
    Object.hasOwn(attentionTasks, reason) &&
    attentionTasks[reason as AttentionReason].actions.includes('accept');
  const shelve: MenuAction[] = issue.run.attention ? ['shelve'] : [];
  if (accepts) return { shown: ['accept'], menu: [...menu.filter((a) => a !== 'accept'), ...shelve, ...clear] };
  return { shown: [], menu: [...menu, ...shelve, ...clear] };
}

/**
 * About how wide a name or a note is drawn at `size` px: a CJK character, a full-width mark or 「…」
 * as wide as the size (the app's fonts leave the ellipsis to the CJK one), anything else 0.6 of it
 * (Latin, digits, spaces, bold included).
 */
export function textWidth(text: string, size: number): number {
  let wide = 0;
  let narrow = 0;
  for (const char of text) {
    if (/[\u2026\u2E80-\u9FFF\u3000-\u303F\uFF00-\uFFEF]/u.test(char)) wide += 1;
    else narrow += 1;
  }
  return Math.ceil(wide * size + narrow * size * 0.6);
}

/** Narrower than this, the issue column is a phone's, whatever its header holds (issue header plan「2. 头部」). */
export const PHONE_BELOW = 560;

/**
 * The header's line is as wide as the column's text (`max-w-3xl`, 20px in from each side), and what
 * each of its parts takes at most, in px: the budget `headerLayout` lays the line out by. Each is
 * what Chromium drew, measured with the column at 1280px (2026-11-24), rounded up: the navigation's
 * chrome 64 (62 with 待你处理's square), ⓘ 52 and its day 58 (今天创建) to 88 (11月20日创建), the
 * plates 82.7 (Done) to 123.5 (In Progress), 确认通过 and 重新打开 98.6, 启动 50.3, 编辑 and 会话
 * 70.3, 「⋯」 32. Between 320 and 1280px the controls should fit without overlap. Keep the full
 * navigation name on desktop and aim for at least `NAME_LEAST` on phones. In these measurements a
 * draft's line is a desktop's from 560 (ⓘ's day from 650), one to confirm from 560 (its day from
 * 620, the note from 720), an ended one from 560 (620, 650), one holding the main branch from 560
 * (its day already, the note from 580).
 * The plate is held to its budget (`HEADER_PLATE_MOST`): a longer category name is cut, whole in the
 * picker's label. Words on their way are wider than a button at rest: 启动中… 78.6,
 * 重新打开中… 126.8, and the word beside 「⋯」 (取消中…) 52; their room is
 * `RIM` and `textWidth`, and the line gives way for them in the same order (`headerLayout`).
 */
const LINE = { max: 768, sides: 40, gap: 8 };
const PART = {
  /** The block navigation without its name: its icon or square, the chevron, its padding, its rim. */
  nav: 64,
  /** Room kept for the name when the column's names are not known: 10 characters (验证通过了，等你确认). */
  name: 140,
  /** The gap between the name and its note; room kept for the note when not known (等了 59 分钟). */
  noteGap: 6,
  note: 77,
  /** ⓘ, its icon and chevron; then the day the issue was made beside them (11月20日创建). */
  info: 52,
  made: 88,
  /** The workflow plate, the widest of the default states (In Progress). */
  plate: 124,
  /** 「⋯」. */
  more: 32,
} as const;
/** The buttons that stand out, each with its icon. */
const BUTTON: Record<ShownAction | 'session', number> = { edit: 72, start: 52, accept: 100, reopen: 100, session: 72 };
/** …and beside their words: the padding and rim, the icon and its gap (启动 has none), rounded up. */
const RIM: Record<ShownAction | 'session', number> = { edit: 44, start: 24, accept: 44, reopen: 44, session: 44 };

/** The most the workflow plate takes in the header's line: its budget, the name cut past it. */
export const HEADER_PLATE_MOST: number = PART.plate;

/**
 * The least of the navigation's name a phone's line keeps, 4 characters (回合结束), before ⓘ gives
 * up its day or words on their way wrap; a shorter name whole.
 */
export const NAME_LEAST = 56;

/** How the header's one line is laid out (`headerLayout`): what stands out and what is in 「⋯」, and what gave way. */
export interface HeaderLayout extends HeaderActions {
  /**
   * A phone's line: the status plate is in Issue 信息 only, at most one button stands out (a
   * draft's 启动, an ended issue's 重新打开), and Issue 信息 and the blocks open as bottom sheets.
   */
  phone: boolean;
  /** The block navigation keeps its note beside the name (等了 11 分钟, 3 条). */
  note: boolean;
  /** ⓘ keeps the day the issue was made beside its icon. */
  made: boolean;
  /**
   * On a phone's line, while what is on its way (`Busy`) says more than there is room for beside the
   * navigation's `NAME_LEAST` and ⓘ's icon: how wide its button may be, its words wrapping onto two
   * lines (never narrower than two lines need).
   */
  wrap?: number;
}

/** What of the header is on its way, in the words it says meanwhile. */
export interface Busy {
  /** The button that stands out saying so: 启动中…, 重新打开中…, 确认中…. */
  button?: { action: ShownAction; label: string };
  /** The action of 「⋯」 on its way, and the word beside 「⋯」 while it is in there (取消中…). */
  going?: { action: MenuAction; word: string };
}

/** What else the header's line has to make room for, beside what stands out. */
export interface LineRoom {
  /** 会话 leads the buttons: the session pane is a drawer. */
  session?: boolean;
  /**
   * How wide the longest name among the column's blocks is drawn (`textWidth` at 14px), and the
   * longest note (at 12px; 0: none has one): the navigation shows the one being read, so the line
   * does not change as the column scrolls. Not known, room for 10 characters and a note.
   */
  name?: number;
  note?: number;
  /** What is on its way: its words are counted as drawn, and the line gives way for them as for anything else. */
  busy?: Busy;
}

/** The line inside the column (`max-w-3xl`, its sides off), and how wide parts side by side are, gaps included. */
const lineOf = (width: number | undefined) => Math.min(width ?? LINE.max, LINE.max) - LINE.sides;
const parts = (widths: number[]) => widths.reduce((sum, part) => sum + part, 0) + (widths.length - 1) * LINE.gap;

/**
 * The header's line in a column `width` wide (undefined before it is measured: as wide as it gets),
 * from what stands out (`headerActions`), what else it holds and what is on its way (`LineRoom`).
 * Short of room it gives way in this order (issue header plan「2. 头部」, its check 16), words on
 * their way counted as drawn: the navigation's note, then ⓘ's day, then the line is a phone's (the
 * plate in Issue 信息), as it is below 560px anyway; only then is the navigation's name cut, and on a
 * phone only down to `NAME_LEAST`. Past that, a button saying what is on its way wraps its words onto
 * two lines (`wrap`); narrower still the name is cut further (320px, words like
 * 重新打开中…). A phone's line shows only 启动 or 重新打开, and then ⓘ is only its icon;
 * 编辑 goes first in 「⋯」, 确认通过 (完成) after it, as 待你处理 has the same button.
 */
export function headerLayout(
  width: number | undefined,
  actions: HeaderActions,
  { session = false, name = PART.name, note = PART.note, busy = {} }: LineRoom = {},
): HeaderLayout {
  const line = lineOf(width);
  const drawn = (part: ShownAction | 'session') =>
    part === busy.button?.action ? Math.max(BUTTON[part], RIM[part] + textWidth(busy.button.label, 14)) : BUTTON[part];
  const said = (menu: readonly MenuAction[]) =>
    busy.going && menu.includes(busy.going.action) ? [textWidth(busy.going.word, 13)] : [];
  const drawer = session ? (['session'] as const) : [];
  if (width === undefined || width >= PHONE_BELOW) {
    // What is left beside the line's other parts and the whole name, for ⓘ's day and the note.
    const room = line - parts([PART.nav + name, PART.info, PART.plate, ...[...actions.shown, ...drawer].map(drawn), ...said(actions.menu), PART.more]);
    const noted = note > 0 ? PART.noteGap + note : 0;
    if (room >= 0) return { ...actions, phone: false, made: room >= PART.made, note: room >= PART.made + noted };
  }
  const main: ShownAction[] = actions.shown.filter((action) => action === 'start' || action === 'reopen');
  const tucked = actions.shown.filter((action): action is 'edit' | 'accept' => action === 'edit' || action === 'accept');
  const menu = [...tucked, ...actions.menu];
  // What is left for the name beside the navigation's icon, ⓘ's own and the rest of the line.
  const room = line - parts([PART.nav, PART.info, ...[...main, ...drawer].map(drawn), ...said(menu), PART.more]);
  const least = Math.min(name, NAME_LEAST);
  const button = busy.button && main.includes(busy.button.action) ? busy.button : undefined;
  return {
    shown: main,
    menu,
    phone: true,
    note: false,
    made: main.length === 0 && room - least >= PART.made,
    ...(button && room < least && { wrap: Math.max(twoLines(button), drawn(button.action) - (least - room)) }),
  };
}

/** The narrowest a button gets with its words on two lines of 13px (IssueColumn's `WRAPPED`), the longer first. */
function twoLines({ action, label }: { action: ShownAction; label: string }): number {
  const chars = [...label];
  return RIM[action] + Math.ceil(textWidth(chars.slice(0, Math.ceil(chars.length / 2)).join(''), 13) * 1.02);
}

export type HeaderState =
  /** A runtime condition without an attention item (automatic waits or a shelved fault), or the worktree directory missing. */
  | { kind: 'condition'; fault: boolean; reason: string }
  /** Something waits for the user: the waiting lamp (a fault's for a fault), the reason, how long. */
  | { kind: 'waiting'; fault: boolean; reason: string; waited: string }
  /** 排队中 · 第 2 位: the issue waits for the main branch (kb/docs/web/workbench.md「主分支」). */
  | { kind: 'queued'; line: string }
  /** The main session is at work (正在合并: the merge session in To Merge): the lamp at work, which session and how long it has gone on. */
  | { kind: 'working'; label: string; number: number; name: string; ran: string }
  /** Over: when it was done (确认通过 or 完成) or cancelled. */
  | { kind: 'ended'; outcome: 'done' | 'cancelled'; day: string; clock: string }
  /** 还没启动. */
  | { kind: 'draft' };

/**
 * How the issue stands, the first that holds: the worktree directory missing (KI-118, as 待你处理
 * shows it); what waits for the user; the main session at work (or starting); when it ended; a draft
 * not started. Nothing otherwise (idle, shelved, an issue that ended before end times were kept: its
 * endedAt is null, never made up). Issue 信息's 会话 row says it (`infoSession`); the header did once.
 */
export function headerState(issue: Issue, now: number): HeaderState | undefined {
  const { attention, session } = issue.run;
  if (worktreeFault(issue)) return { kind: 'condition', fault: true, reason: FAULT_TITLE };
  if (attention) {
    return {
      kind: 'waiting',
      fault: attention.reason === 'error',
      reason: attentionLabel(attention.reason),
      waited: formatSpan(now - Date.parse(attention.since)),
    };
  }
  if (issue.run.status === 'usage_limited' || issue.run.status === 'error') {
    return {
      kind: 'condition',
      fault: issue.run.status === 'error',
      reason: issue.run.status === 'error' ? '出错' : '等待额度',
    };
  }
  // Queued, its planning session may still be up (resumed after a restart): the queue is what it does.
  if (issue.run.status === 'waiting' && issue.run.queue) {
    return { kind: 'queued', line: queuePlace(issue.run.queue) };
  }
  if (session) {
    const activity = sessionActivity(session);
    if (session.report?.status === 'reporting' || activity === 'starting' || (activity === 'working' && !session.waitingForUser)) {
      return {
        kind: 'working',
        label:
          session.report?.status === 'reporting'
            ? '整理中'
            : session.source === 'merge' && inToMerge(issue)
              ? '正在合并'
              : session.source === 'rebase' && activity === 'working'
                ? '正在 rebase'
                : activity === 'starting'
                ? 'Agent 启动中'
                : 'Agent 在工作',
        number: issueSessions(issue).findIndex((held) => held.id === session.id) + 1,
        name: session.name,
        ran: formatSpan(sessionSpan(session, now)),
      };
    }
  }
  const status = displayStatus(issue);
  if (status === 'done' || status === 'cancelled') {
    if (!issue.endedAt) return undefined;
    return {
      kind: 'ended',
      outcome: status === 'done' ? 'done' : 'cancelled',
      day: dayLabel(new Date(issue.endedAt), new Date(now)),
      clock: formatClock(issue.endedAt),
    };
  }
  if (status === 'draft') return { kind: 'draft' };
  return undefined;
}
