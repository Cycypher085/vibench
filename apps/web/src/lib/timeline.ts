import type { IssueItemVersion, Item, ItemPage, RequestItem, ToolCallItem } from './api/types.ts';
import { REQUEST_PLATE, PLATE as VERSION_PLATE } from './plan-review.ts';

/** The part of a session's view the web holds: a contiguous run of items up to the newest one. */
export interface Timeline {
  /** Oldest first, by id. */
  items: Item[];
  /** There are older items on the server. */
  hasOlder: boolean;
  /**
   * How many turns come before the first one held, as the server counted them (`ItemPage`): the
   * turns of the session are numbered from its start with it (`turnNumbers` in turns.ts).
   */
  turnsBefore: number;
}

/** A released question can still be answered several turns later. */
export function pendingQuestion(timeline: Timeline | undefined): RequestItem | undefined {
  return timeline?.items.findLast(
    (item): item is RequestItem =>
      item.kind === 'request' &&
      item.state === 'pending' &&
      (item as RequestItem).request.kind === 'question' &&
      blocksForAnswer(item as RequestItem),
  );
}

export function timelineFromPage(page: ItemPage): Timeline {
  return upsertItems({ items: [], hasOlder: page.hasMore, turnsBefore: page.turnsBefore }, page.items);
}

/**
 * Adds new items and replaces changed ones, keeping id order. A copy that is older than the
 * one already held is ignored, so a slow response cannot undo a newer push.
 */
export function upsertItems(timeline: Timeline, incoming: Item[]): Timeline {
  if (incoming.length === 0) return timeline;
  const byId = new Map(timeline.items.map((item) => [item.id, item]));
  let changed = false;
  for (const item of incoming) {
    const held = byId.get(item.id);
    if (held && held.updatedAt > item.updatedAt) continue;
    byId.set(item.id, item);
    changed = true;
  }
  if (!changed) return timeline;
  return { ...timeline, items: [...byId.values()].sort((a, b) => a.id - b.id) };
}

/**
 * Puts a page of older items in front. The turns before, and whether there are older items, are the
 * page's when it brings the first item now held; a page that reaches no further back (a read that
 * crossed another, longer one) leaves them. An empty page: nothing is older.
 */
export function prependOlder(timeline: Timeline, page: ItemPage): Timeline {
  const merged = upsertItems(timeline, page.items);
  const first = page.items[0];
  if (!first) return { ...merged, hasOlder: page.hasMore };
  if (first.id !== merged.items[0]?.id) return merged;
  return { ...merged, hasOlder: page.hasMore, turnsBefore: page.turnsBefore };
}

export function oldestItemId(timeline: Timeline): number | undefined {
  return timeline.items[0]?.id;
}

/**
 * The request claude is waiting on, if any: a pending request in the current turn. While it
 * waits the session counts as busy, but it is the user's turn. A request left by a restart of the
 * dispatcher (detached) still waits for the user across the interruption and the resume, until
 * something else happens in the session.
 */
export function awaitingAnswer(timeline: Timeline | undefined): RequestItem | undefined {
  if (!timeline) return undefined;
  // Nothing but the interruption and the resume lies between the item and now.
  let quiet = true;
  for (let index = timeline.items.length - 1; index >= 0; index -= 1) {
    const item = timeline.items[index]!;
    if (item.kind === 'request' && item.state === 'pending' && blocksForAnswer(item as RequestItem)) return item as RequestItem;
    if (!RESTART_MARKS.has(item.kind)) quiet = false;
    if (ENDS_TURN.has(item.kind)) return quiet ? detachedBefore(timeline.items, index) : undefined;
  }
  return undefined;
}

/**
 * The pending request right before the interruption at `index`, when it is one that outlives it.
 * The dispatcher may have restarted more than once since.
 */
function detachedBefore(items: Item[], index: number): RequestItem | undefined {
  const before = items.slice(0, index).findLast((item) => !RESTART_MARKS.has(item.kind));
  if (before?.kind !== 'request') return undefined;
  const request = before as RequestItem;
  return request.state === 'pending' && request.detached === true && blocksForAnswer(request) ? request : undefined;
}

function blocksForAnswer(item: RequestItem): boolean {
  return item.request.kind !== 'question' || !item.request.questions?.length || item.request.questions.some(question => question.isBlocking);
}

/**
 * The kinds of item that end a turn of the session: after each of them a new block of the register
 * begins. The server counts the same kinds for the turns before a page (TURN_ENDING_KINDS in
 * apps/server/src/domain/issue-sessions/items.ts), and so does the pretend server
 * (src/storybook/fake-server/sessions.ts); a kind added here goes there too, or turn numbers drift.
 */
const ENDS_TURN = new Set(['turn_end', 'session_ended', 'session_interrupted']);

export function endsBlock(item: Item): boolean {
  return ENDS_TURN.has(item.kind);
}

/** What a restart of the dispatcher leaves on the timeline. */
const RESTART_MARKS = new Set(['session_interrupted', 'session_started']);

/** What goes on in the block of the register an entry is in. */
export interface BlockActivity {
  /** claude is at work in this block. */
  working: boolean;
  /** The tool with which claude waits on the user in this block, e.g. AskUserQuestion. */
  waitingOn?: string;
  /** The calls whose question or plan the user handled, by toolUseId (`handledCalls`). */
  handled?: ReadonlyMap<string, CallHandled>;
}

/**
 * What the user did with the question or plan a call of the agent's asked them with. answered: a
 * question answered; also a plan whose version the web does not hold, or whose answer was not kept
 * (closed). revised: the plan sent back with the user's review. executed: the plan carried out.
 */
export type CallHandled = 'answered' | 'revised' | 'executed';

const HANDLED = new Set<string>(['answered', 'revised', 'executed']);

export function isHandled(state: string): state is CallHandled {
  return HANDLED.has(state);
}

/**
 * The calls among these items whose question or plan the user has handled, by the toolUseId their
 * request names, as the requests and the plan's versions (`versionOf`) stand now (KI-13.4,
 * KI-14.5). Such a call often got no result: executing a plan stops the session that asked, and a
 * detached request's process went before the answer came to the agent as a message. A permission
 * is no such call: allowing it is not doing it. A request that waits again (the planning session
 * could not be stopped, the executing session was deleted) is not handled, and its call shows as
 * it did before. The latest request naming a call decides.
 */
export function handledCalls(
  items: Item[],
  versionOf: (versionId: string) => IssueItemVersion | undefined = () => undefined,
): Map<string, CallHandled> {
  const handled = new Map<string, CallHandled>();
  for (const item of items) {
    if (item.kind !== 'request') continue;
    const request = item as RequestItem;
    if (!request.toolUseId) continue;
    const how = requestHandled(request, versionOf);
    if (how) handled.set(request.toolUseId, how);
    else handled.delete(request.toolUseId);
  }
  return handled;
}

function requestHandled(
  request: RequestItem,
  versionOf: (versionId: string) => IssueItemVersion | undefined,
): CallHandled | undefined {
  if (request.state !== 'answered') return undefined;
  if (request.request.kind === 'question') return 'answered';
  if (request.request.kind !== 'plan') return undefined;
  const state = request.issueItemVersionId == null ? undefined : versionOf(request.issueItemVersionId)?.state;
  return state === 'executed' ? 'executed' : state === 'revised' ? 'revised' : 'answered';
}

/**
 * How a tool call shows. A call with an outcome shows it. One without (running, unfinished) whose
 * question or plan the user handled shows what the user did (`handledCalls`): the call came to
 * that, though the agent never got its result. Else one still marked running is running while its
 * turn goes on, and waits when it is the call claude asks the user with; after the turn it never
 * got to the end (timelines written before the server said so itself).
 */
export function toolCallState(item: ToolCallItem, block: BlockActivity): string {
  if (item.state !== 'running' && item.state !== 'unfinished') return item.state;
  const handled = block.handled?.get(item.toolUseId);
  if (handled) return handled;
  if (item.state === 'unfinished') return item.state;
  if (block.waitingOn === item.name) return 'waiting';
  // While claude waits for an answer the turn is not over: other calls of it are still running.
  return block.working || block.waitingOn !== undefined ? 'running' : 'unfinished';
}

/** Each state of a call as `toolCallState` gives it, in words; what the user did with a request as its card's plate says it. */
const CALL_STATE_LABEL: Record<string, string> = {
  running: '运行中',
  waiting: '等你回答',
  done: '完成',
  error: '出错',
  unfinished: '未完成',
  answered: REQUEST_PLATE.answered!,
  revised: VERSION_PLATE.revised!,
  executed: VERSION_PLATE.executed!,
};

/** A call's state in words (`toolCallState`); a state the web does not know, as it came. */
export function callStateLabel(state: string): string {
  return Object.hasOwn(CALL_STATE_LABEL, state) ? CALL_STATE_LABEL[state]! : state;
}
