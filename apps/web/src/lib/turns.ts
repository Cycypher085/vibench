import type {
  AssistantTextItem,
  BackgroundStoppedItem,
  InterruptItem,
  Item,
  RequestItem,
  SessionInterruptedItem,
  SessionStartedItem,
  ToolCallItem,
  TurnEndItem,
  UserMessageItem,
} from './api/types.ts';
import { plainPreview } from './activities.ts';
import { type BlockActivity, callStateLabel, endsBlock, toolCallState } from './timeline.ts';

// The turns of a session, as the Workbench's session pane folds each of them to a card: the blocks
// of the register, the steps of a turn and the tools it used, the answer it came to, the message
// that opened it and those sent on the way, a request that still waits, and how it ended.

/** Splits the entries into blocks, each ending with a turn or the end of a process (`endsBlock`). */
export function toBlocks(items: Item[]): Item[][] {
  const blocks: Item[][] = [];
  let current: Item[] = [];
  for (const item of items) {
    current.push(item);
    if (endsBlock(item)) {
      blocks.push(current);
      current = [];
    }
  }
  if (current.length > 0) blocks.push(current);
  return blocks;
}

/**
 * What a restart of the dispatcher leaves when nothing else happens: the session resumed, or
 * interrupted with the dispatcher (not stopped by Claude's guard, which waits for the user).
 */
function isRestartMark(item: Item): boolean {
  if (item.kind === 'session_started') return (item as SessionStartedItem).resumed;
  return item.kind === 'session_interrupted' && (item as SessionInterruptedItem).reason === undefined;
}

function isRestartBlock(block: Item[]): boolean {
  return block.length > 0 && block.every(isRestartMark);
}

/**
 * The blocks as the register draws them (`toBlocks`), with blocks next to each other that hold
 * nothing but restarts made one: a session the dispatcher went down under again and again while it
 * waited is one run of restarts, not a sheet for each. Such blocks are no turns: no number moves.
 */
export function registerBlocks(items: Item[]): Item[][] {
  const blocks: Item[][] = [];
  for (const block of toBlocks(items)) {
    const last = blocks.at(-1);
    if (last && isRestartBlock(last) && isRestartBlock(block)) blocks[blocks.length - 1] = [...last, ...block];
    else blocks.push(block);
  }
  return blocks;
}

/** A run of restarts folded to one line: its entries, how often the session came back, and the interruption it is still in. */
export interface RestartRun {
  folded: Item[];
  resumed: number;
  /** The last interruption, not resumed yet: drawn as it is, after the fold. */
  tail: Item | undefined;
}

/**
 * How a block of the register folds when it is a run of restarts (`registerBlocks`) in which the
 * session came back at least twice; undefined for any other block, drawn as it is.
 */
export function restartRun(block: Item[]): RestartRun | undefined {
  if (!isRestartBlock(block)) return undefined;
  const tail = block.at(-1)!.kind === 'session_interrupted' ? block.at(-1) : undefined;
  const folded = tail ? block.slice(0, -1) : block;
  const resumed = folded.filter((item) => item.kind === 'session_started').length;
  return resumed >= 2 ? { folded, resumed, tail } : undefined;
}

/**
 * Besides the ends (`endsBlock`), the kinds of entry that are no turn's content: the session getting
 * ready, the user's interrupt, which can come when claude is idle, claude's context cleared (/clear),
 * and the server stopping background tasks, which it does once the turn is over (an orphan's line
 * after the turn's end is alone until the stop wakes claude: not a turn of its own, 0 步 未完成).
 * The server counts the turns before a page by the same rule (NOT_CONTENT_KINDS in apps/server/src/domain/issue-sessions/items.ts),
 * and so does the pretend server (src/storybook/fake-server/sessions.ts); a kind added here goes
 * there too, or turn numbers drift.
 */
const NOT_CONTENT = new Set(['session_started', 'interrupt', 'background_stopped', 'context_cleared', 'compaction']);

/**
 * A block is a turn when it holds more than its end, the session getting ready and interrupts: a
 * message of the user's or the server's, a step of claude's, a request, an entry the web does not
 * know (when unsure, an entry is content: a card too many beats a turn lost). One holding nothing
 * else, as the process stopping after the issue is cancelled or the empty turns the usage limit
 * leaves, is not a turn: drawn entry by entry, it takes no number.
 */
export function isTurn(block: Item[]): boolean {
  return block.some((item) => !endsBlock(item) && !NOT_CONTENT.has(item.kind));
}

/**
 * The number of each block that is a turn, counted from the session's start: the turns before the
 * first one held (`Timeline.turnsBefore`), then the turns among the blocks. A block that is no turn
 * has none. The oldest block held is a turn as the others are, by what it holds: when the entries
 * read begin with what is left of a turn after its last message or step (an interrupt, its end),
 * those are drawn as lines, and the server has counted that turn before them.
 */
export function turnNumbers(blocks: Item[][], turnsBefore: number): (number | undefined)[] {
  let turns = turnsBefore;
  return blocks.map((block) => {
    if (!isTurn(block)) return undefined;
    turns += 1;
    return turns;
  });
}

/** The kinds of the register the web knows; any other kind is a step it cannot name. */
const KNOWN_KINDS = new Set([
  'user_message',
  'assistant_text',
  'tool_call',
  'request',
  'turn_end',
  'session_started',
  'session_ended',
  'interrupt',
  'session_interrupted',
  'unrenderable_event',
  'background_stopped',
  'context_cleared',
  'compaction',
  'auth_mismatch',
]);

/**
 * A step of claude's: a tool call, a note of its own, or an entry the web cannot show (a kind it
 * does not know, an event that broke the protocol), which is counted rather than dropped.
 */
function isStep(item: Item): boolean {
  return (
    item.kind === 'tool_call' ||
    item.kind === 'assistant_text' ||
    item.kind === 'unrenderable_event' ||
    !KNOWN_KINDS.has(item.kind)
  );
}

export interface Steps {
  count: number;
  /** The steps in their order. */
  items: Item[];
  /** Each tool used, most used first; as many uses, first used first. */
  tools: { name: string; count: number }[];
  /** claude's notes among them. */
  texts: number;
  /** Tool calls that came back with an error. */
  errors: number;
  /** Entries the web cannot show. */
  unknown: number;
  latest: Item | undefined;
}

/** The steps among these entries: claude's calls and notes, and what the web cannot show. */
export function turnSteps(items: Item[]): Steps {
  const steps = items.filter(isStep);
  const tools = new Map<string, number>();
  let texts = 0;
  let errors = 0;
  let unknown = 0;
  for (const item of steps) {
    if (item.kind === 'tool_call') {
      const call = item as ToolCallItem;
      tools.set(call.name, (tools.get(call.name) ?? 0) + 1);
      if (call.state === 'error') errors += 1;
    } else if (item.kind === 'assistant_text') texts += 1;
    else unknown += 1;
  }
  return {
    count: steps.length,
    items: steps,
    tools: [...tools].map(([name, used]) => ({ name, count: used })).sort((a, b) => b.count - a.count),
    texts,
    errors,
    unknown,
    latest: steps.at(-1),
  };
}

/** What a turn used, as one line: `Edit 5 · Bash 3 · Read 2 · 文字 3 段`, past four tools the rest counted together. */
export function toolLine(steps: Steps, most = 4): string {
  const shown = steps.tools.slice(0, most).map((tool) => `${tool.name} ${tool.count}`);
  const rest = steps.tools.slice(most).reduce((sum, tool) => sum + tool.count, 0);
  return [
    ...shown,
    ...(rest > 0 ? [`其他 ${rest}`] : []),
    ...(steps.texts > 0 ? [`文字 ${steps.texts} 段`] : []),
    ...(steps.unknown > 0 ? [`不认识的记录 ${steps.unknown} 条`] : []),
  ].join(' · ');
}

/**
 * claude's answer, the turn it ended having come to its end: its words when they are the last thing
 * in the turn, after every call and every message of the user's. A turn interrupted, failed or cut
 * short by the usage limit came to no answer; its last words are a step like the others.
 */
export function finalReply(block: Item[]): AssistantTextItem | undefined {
  const end = block.at(-1);
  if (end?.kind !== 'turn_end' || (end as TurnEndItem).outcome !== 'completed') return undefined;
  const last = block.findLast((item) => isStep(item) || item.kind === 'user_message');
  return last?.kind === 'assistant_text' ? (last as AssistantTextItem) : undefined;
}

/** A whole turn, for the card that stands for it folded. */
export interface Turn {
  /** The message that opened it, before any step: the user's or one of the server's (`origin`). A turn read from its middle on, or one claude carried on without a message, has none. */
  opening: UserMessageItem | undefined;
  /** The other messages, sent while claude was at it. */
  extraMessages: UserMessageItem[];
  /** Its steps, claude's answer left out. */
  steps: Steps;
  reply: AssistantTextItem | undefined;
  /** What ended it; none while it goes on. */
  end: Item | undefined;
  /** A request of claude's in it that still waits: the last one. */
  pending: RequestItem | undefined;
  /** As the turn's end recorded it, else from its first entry to its last before the end (`span`). */
  durationMs: number | undefined;
  /** Interrupts that did not go through. */
  failedInterrupts: InterruptItem[];
  /** The server stopping background tasks of the session: what woke claude, or what it was told. */
  stops: BackgroundStoppedItem[];
  /** claude's context cleared (/clear): it does not remember what came before. */
  cleared: Item[];
  compactions: Item[];
  authMismatches: Item[];
}

export function turnOf(block: Item[]): Turn {
  const last = block.at(-1);
  const end = last && endsBlock(last) ? last : undefined;
  const reply = finalReply(block);
  const messages = block.filter((item) => item.kind === 'user_message') as UserMessageItem[];
  const firstStep = block.findIndex(isStep);
  const opening = messages.find((message) => firstStep === -1 || block.indexOf(message) < firstStep);
  const recorded = end?.kind === 'turn_end' ? (end as TurnEndItem).durationMs : undefined;
  return {
    opening,
    extraMessages: messages.filter((message) => message !== opening),
    steps: turnSteps(block.filter((item) => item !== reply)),
    reply,
    end,
    pending: block.findLast((item) => item.kind === 'request' && (item as RequestItem).state === 'pending') as
      | RequestItem
      | undefined,
    durationMs: recorded ?? span(block, end),
    failedInterrupts: block.filter(
      (item) => item.kind === 'interrupt' && (item as InterruptItem).error !== undefined,
    ) as InterruptItem[],
    stops: block.filter((item) => item.kind === 'background_stopped') as BackgroundStoppedItem[],
    compactions: block.filter((item) => item.kind === 'compaction'),
    cleared: block.filter((item) => item.kind === 'context_cleared'),
    authMismatches: block.filter((item) => item.kind === 'auth_mismatch'),
  };
}

/**
 * How long a turn took when its end did not record it: from its first entry to its last step or
 * message before the end. A session that went away or a process that stopped is written down when
 * it is noticed, maybe days after claude stopped to wait for the user, and that wait is not the
 * turn's. A turn going on runs to its last entry so far. A turn of one entry before its end, or of
 * its end alone, took no time worth saying.
 */
function span(block: Item[], end: Item | undefined): number | undefined {
  const first = block[0];
  const last = end ? block.slice(0, -1).findLast((item) => isStep(item) || item.kind === 'user_message') : block.at(-1);
  if (!first || !last || last === first) return undefined;
  return Date.parse(last.createdAt) - Date.parse(first.createdAt);
}

export type EndTone = 'done' | 'fault' | 'off';

const OUTCOMES: Record<string, { tone: EndTone; label: string }> = {
  completed: { tone: 'done', label: '回合结束' },
  // The user's stop, not a fault: unlit.
  interrupted: { tone: 'off', label: '已被你打断' },
  error: { tone: 'fault', label: '回合出错' },
  usage_limit: { tone: 'off', label: '额度用完' },
};

/**
 * How the turn's end shows on its card: the lamp and the words, as its line on the register says
 * them. While claude works or waits for the user the card says so instead; the session pane knows.
 */
export function turnEndState(end: Item | undefined): { tone: EndTone; label: string } {
  if (end?.kind === 'turn_end') {
    const outcome = (end as TurnEndItem).outcome;
    return OUTCOMES[outcome] ?? { tone: 'fault', label: `回合结束（${outcome}）` };
  }
  if (end?.kind === 'session_ended') return { tone: 'off', label: '进程已停止' };
  if (end?.kind === 'session_interrupted')
    return { tone: 'off', label: (end as SessionInterruptedItem).reason === 'paused' ? '暂停连接' : '会话中断' };
  return { tone: 'off', label: '未完成' };
}

/** The entry that ended the turn, unless it is a turn that came to its end as it should: shown on the folded card too. */
export function abnormalEnd(block: Item[]): Item | undefined {
  const last = block.at(-1);
  if (!last || !endsBlock(last)) return undefined;
  return last.kind === 'turn_end' && (last as TurnEndItem).outcome === 'completed' ? undefined : last;
}

/** How a step shows on the strip: a call as its lamp would (`toolCallState`), a note of claude's as `text`, the rest as `unknown`. */
export function stepState(item: Item, block: BlockActivity): string {
  if (item.kind === 'tool_call') return toolCallState(item as ToolCallItem, block);
  if (item.kind === 'assistant_text') return 'text';
  return 'unknown';
}

/** A step in words: the call, what it was given and how it stands; the start of claude's note; what the web cannot show. */
export function stepLabel(item: Item, block: BlockActivity): string {
  if (item.kind === 'tool_call') {
    const call = item as ToolCallItem;
    const state = toolCallState(call, block);
    return `${[call.name, call.summary].filter(Boolean).join(' ')}，${callStateLabel(state)}`;
  }
  if (item.kind === 'assistant_text') return firstLine((item as AssistantTextItem).text);
  if (item.kind === 'unrenderable_event') return '有一条消息无法显示';
  return `不认识的记录（${item.kind}）`;
}

/** The first line of claude's text that is not blank, its markdown marks (heading, list, quote) taken off. */
export function firstLine(text: string): string {
  const line = text.split('\n').find((held) => held.trim() !== '') ?? '';
  return line.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s*)/, '').trim();
}

/** The first line of the user's message that is not blank, exactly as written. */
export function openingLine(text: string): string {
  return text.split('\n').find((held) => held.trim() !== '') ?? '';
}

/** claude's answer as plain lines for its preview (`plainPreview`), the rules of its tables left out. */
export function replyPreview(text: string): string {
  return plainPreview(text)
    .split('\n')
    .filter((line) => !/^[|:\- ]+$/.test(line))
    .join('\n');
}
