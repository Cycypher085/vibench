import type { AssistantTextItem, Item, Project, WorkbenchCard } from './api/types.ts';
import { displayStatus } from './workflow-state.ts';
import { endsBlock } from './timeline.ts';
import { type CardGroup, lingering, type WorkbenchTab } from './workbench.ts';

// What the Workbench's sidebar and issue column work out from the data, without React.

/** Where the selected card stood in the shown tab: the place it keeps if it leaves the tab. */
export interface HeldPlace {
  issueId: string;
  tab: WorkbenchTab;
  projectId: string;
  /** The position of its project's group among the groups. */
  groupIndex: number;
  /** Its position within the group. */
  index: number;
  /** It was a draft: leaving 暂缓 it was started (已启动), where a shelved one was handled (已处理). */
  draft: boolean;
}

/** The selected card's place in the tab, while it is in it; undefined when it is not there. */
export function heldPlace(groups: CardGroup[], selected: string | undefined, tab: WorkbenchTab): HeldPlace | undefined {
  if (selected === undefined) return undefined;
  for (const [groupIndex, group] of groups.entries()) {
    const index = group.cards.findIndex((card) => card.issue.id === selected);
    if (index >= 0)
      return { issueId: selected, tab, projectId: group.project.id, groupIndex, index, draft: displayStatus(group.cards[index]!.issue) === 'draft' };
  }
  return undefined;
}

/**
 * The place the sidebar holds after a render, from the one it held before: the selected card's
 * place while it is in the tab (`place`, from heldPlace). Once the card has left, the place it had
 * is kept only while the same card stays selected in the same tab; another card or another tab
 * drops it, so that coming back to the tab does not bring the card back with its plate.
 */
export function nextHeldPlace(
  held: HeldPlace | undefined,
  place: HeldPlace | undefined,
  selected: string | undefined,
  tab: WorkbenchTab,
): HeldPlace | undefined {
  if (place) return place;
  return held && held.issueId === selected && held.tab === tab ? held : undefined;
}

interface ShownCard {
  card: WorkbenchCard;
  /** The card left the tab while selected: what it became (已处理, 已完成…). It stays faded in its place. */
  lingering?: string;
}

export interface ShownGroup {
  project: Project;
  cards: ShownCard[];
}

/**
 * The groups of the tab as shown: the selected card, when it has left the tab since it was last
 * seen in it, is put back where it stood with what it became. Counts are not affected: they come
 * from all the cards, where the card is counted once, in its new tab.
 */
export function withLingering(
  groups: CardGroup[],
  held: HeldPlace | undefined,
  cards: WorkbenchCard[],
  selected: string | undefined,
  tab: WorkbenchTab,
  projects: Project[],
  now = Date.now(),
): ShownGroup[] {
  const shown: ShownGroup[] = groups.map((group) => ({ project: group.project, cards: group.cards.map((card) => ({ card })) }));
  if (!held || held.issueId !== selected || held.tab !== tab) return shown;
  if (groups.some((group) => group.cards.some((card) => card.issue.id === selected))) return shown;
  const card = cards.find((held) => held.issue.id === selected);
  const project = projects.find((project) => project.id === held.projectId);
  if (!card || !project) return shown;
  const label = lingering(selected, tab, card, now, held.draft);
  if (!label) return shown;
  let group = shown.find((group) => group.project.id === held.projectId);
  if (!group) {
    group = { project, cards: [] };
    shown.splice(Math.min(held.groupIndex, shown.length), 0, group);
  }
  group.cards.splice(Math.min(held.index, group.cards.length), 0, { card, lingering: label });
  return shown;
}

/**
 * What claude said last: the last text of the turn that ended last, the one the issue waits on
 * after a turn. Nothing when that turn had no text.
 */
export function lastReply(items: Item[]): AssistantTextItem | undefined {
  const end = items.findLastIndex((item) => item.kind === 'turn_end');
  if (end < 0) return undefined;
  for (let index = end - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (item.kind === 'assistant_text') return item as AssistantTextItem;
    if (endsBlock(item)) return undefined;
  }
  return undefined;
}

/** Same boundaries as replyBeforeRequest in the server's domain/activities.ts. */
export function replyBefore(items: Item[], requestId: string): AssistantTextItem | undefined {
  const request = items.findLastIndex(item => item.kind === 'request' && item.requestId === requestId);
  for (let index = request - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (item.kind === 'assistant_text') return item as AssistantTextItem;
    if (endsBlock(item) || item.kind === 'request' || item.kind === 'user_message') break;
  }
  return undefined;
}
