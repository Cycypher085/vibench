import { THREAD_KEY, threadEntry, type ThreadEntry } from './thread.ts';
// The Router's tools as it sees them (kb/plans/coordinator/coordinator-loop.md「这一期的工具」): each tool's
// description and its parameters', what a call returns, and why one is turned away. Plain data in,
// text out: the coordinator package reads the values and has cut the long ones already.

export interface RouterToolText {
  description: string;
  params: Record<string, string>;
}

export const ROUTER_TOOL_TEXT = {
  write_status: {
    description:
      "Write the Coordinator's Status: what the work is for (goal), where it is now (summary) and what comes next (next). The first time, give all three and a title, a few words that name the work. After that, give only the parts that change, and no title. Write summary and next as Markdown lists, one matter per item.",
    params: {
      goal: 'What the work is for, in a sentence or two.',
      summary: 'Where the work is now.',
      next: 'What comes next.',
      title: 'A few words that name the work. Only with the first Status.',
    },
  },
  record_decision: {
    description:
      'Record a user choice from chat or a direct conversation that later work must follow. Do not record Question answers: a Question keeps its answer. Exception: an answer that changes or ends an existing Decision, linked with that Decision. Exclude proposals and work assignments.',
    params: {
      chose: 'What was chosen.',
      why: 'Why it was chosen.',
      links:
        'Related IDs. Use E: for a visible entry, D for a Decision, Q for a Question and A for an Artifact, each followed by a positive integer without leading zeros. Artifact IDs require a version, e.g. A5-1 or A5-2.',
    },
  },
  read_status: {
    description:
      'Read the Status: its three parts, the recent Decisions and the recent entries of the Thread, one line each.',
    params: {},
  },
  list: {
    description: 'List the Decisions, or the entries of the Thread, one line each: the id and the first sentence.',
    params: {
      what: 'decisions or entries.',
      before:
        'Entries only. List entries before this ID, which is E: followed by a positive integer without leading zeros. Default: the latest.',
      limit: 'Entries only: how many, at most 100. Default 20.',
    },
  },
  read: {
    description:
      'Read one entry or Decision: all its fields and the ids of what it links to. A long content is cut in the middle.',
    params: {
      id: 'Use E: for an entry and D for a Decision, each followed by a positive integer without leading zeros.',
    },
  },
  set_reminder: {
    description: 'Set a reminder with a short note. The reminder wakes you at its due time.',
    params: {
      after_minutes: 'Minutes from now, from 1 to 10080 (7 days). Fractions are allowed.',
      text: 'What to check or do when the reminder is due. Use 1 to 500 characters with at least one non-whitespace character.',
    },
  },
  cancel_reminder: {
    description: 'Cancel a pending reminder.',
    params: {
      id: 'Reminder ID, such as R3.',
    },
  },
} as const satisfies Record<string, RouterToolText>;

export type RouterToolName = keyof typeof ROUTER_TOOL_TEXT;

export const reminderTextError =
  'Supply reminder text with 1 to 500 characters and at least one non-whitespace character';

export function reminderSetText(id: string, dueAt: string): string {
  return `Reminder ${id} set for ${dueAt}.`;
}

export function reminderCancelledText(id: string): string {
  return `Reminder ${id} cancelled.`;
}

/** What write_status returns: the parts it wrote; the user's title, when it kept that one. */
export function composeStatusWritten(input: { parts: string[]; userTitle: string | null }): string {
  const written = `Status written: ${input.parts.join(', ')}.`;
  if (input.userTitle === null) return written;
  return `${written} The title was not used: the user named this Coordinator "${input.userTitle}".`;
}

export function composeDecisionRecorded(id: string): string {
  return `Recorded ${id}.`;
}

/** Why a call was turned away, said to the Router. */
export type RouterToolRejection =
  | { kind: 'no_coordinator'; coordinatorId: string }
  | { kind: 'coordinator_ended' }
  | { kind: 'session_replaced'; sessionId: string }
  | { kind: 'no_tool'; name: string }
  | { kind: 'bad_arguments'; issues: string[] }
  | { kind: 'status_first'; missing: string[] }
  | { kind: 'status_nothing' }
  | { kind: 'status_title' }
  | { kind: 'not_found'; ids: string[] }
  | { kind: 'decision_answer'; ids: string[] }
  | { kind: 'reminder_missing' | 'reminder_fired' | 'reminder_cancelled'; id: string }
  | { kind: 'failed'; message: string };

export function composeToolRejection(rejection: RouterToolRejection): string {
  switch (rejection.kind) {
    case 'no_coordinator':
      return `There is no Coordinator ${rejection.coordinatorId}. Stop using this Coordinator address.`;
    case 'coordinator_ended':
      return 'This Coordinator has ended. Stop making calls here.';
    case 'session_replaced':
      return `Session ${rejection.sessionId} is no longer the Router's: it was replaced. Stop making calls from this session.`;
    case 'no_tool':
      return `Tool ${rejection.name} is unavailable to this caller. Use a tool offered to this session.`;
    case 'bad_arguments':
      return `Correct the following arguments before calling again: ${rejection.issues.join('; ')}.`;
    case 'status_first':
      return `This is the first Status: give goal, summary, next and title. Missing: ${rejection.missing.join(', ')}.`;
    case 'status_nothing':
      return 'Give at least one of goal, summary and next.';
    case 'status_title':
      return 'Omit title and supply the Status parts that changed.';
    case 'not_found':
      return `Unavailable to this call: ${rejection.ids.join(', ')}. Use IDs from records visible to you.`;
    case 'decision_answer':
      return `Not recorded: a Question keeps its answer (${rejection.ids.join(', ')}). Record an answer only when it changes or ends an existing Decision, and link that Decision.`;
    case 'reminder_missing':
      return `No reminder ${rejection.id} exists here. Use list reminders to find pending IDs.`;
    case 'reminder_fired':
      return `Reminder ${rejection.id} has already fired.`;
    case 'reminder_cancelled':
      return `Reminder ${rejection.id} was already cancelled.`;
    case 'failed':
      return `The tool failed: ${rejection.message}. Report the failure before relying on this action.`;
  }
}

/** One line of a list: a Decision and what was chosen, its first sentence. */
export interface RouterDecisionLine {
  id: string;
  text: string;
}

export function routerDecisionLine(line: RouterDecisionLine): string {
  return `${line.id} ${line.text}`;
}

export type RouterListInput =
  | { what: 'decisions'; lines: RouterDecisionLine[] }
  | { what: 'entries'; lines: ThreadEntry[]; earlier: string | null };

/** What list returns. entries: oldest first; earlier is the id to list before for more. */
export function composeRouterList(input: RouterListInput): string {
  if (input.what === 'decisions')
    return input.lines.length ? input.lines.map(routerDecisionLine).join('\n') : 'No Decisions yet.';
  if (!input.lines.length) return 'No entries.';
  const lines = [THREAD_KEY, ...input.lines.map(threadEntry)];
  if (input.earlier !== null) lines.push(`More before these: list with before "${input.earlier}".`);
  return lines.join('\n');
}

/** What read returns: the id, each field on a line of its own, then the content (cut already when long). */
export interface RouterRecordInput {
  id: string;
  fields: { name: string; value: string }[];
  /** The content: the entry's, or a Decision's reasons. */
  body: { name: string; text: string }[];
  note?: string;
}

export function composeRouterRecord(input: RouterRecordInput): string {
  const fields = input.fields.map((field) => `${field.name}: ${field.value}`);
  const body = input.body.map((part) => `${part.name}:\n${part.text}`);
  return [[input.id, ...fields].join('\n'), ...body, ...(input.note ? [input.note] : [])].join('\n\n');
}

/** Where a long content was cut: how many characters were left out. */
export function omittedNote(count: number): string {
  return `[… ${count} chars omitted …]`;
}
