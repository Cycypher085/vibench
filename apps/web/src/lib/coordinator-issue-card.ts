import type { IssueState } from './api/types.ts';
import type { ThreadEntry } from './coordinator-thread.ts';

// The Thread's rows for a call on an Issue of the project (plan coordinator/issue-access PRD 5): the
// Router's reads and writes, a Worker's writes (its reads are not recorded). Only a call that succeeded
// gets a row, its number from the call's `links`; a refused one has none and stays on the tool line, and
// so does `list_issues`, which names no Issue.

type IssueCallKind = 'read' | 'file' | 'comment' | 'create' | 'state';

/** A successful call on one Issue. */
export type IssueCall = ({ kind: 'state'; state: IssueState } | { kind: Exclude<IssueCallKind, 'state'> }) & {
  /** The Issue's number in the project (`#N`). */
  n: number;
  /** The material read (`read_issue_file`'s `path`); null for the other kinds. */
  path: string | null;
  /** The Worker who wrote; null for the Router. */
  worker: string | null;
  /** The original comment, including leading and trailing whitespace, to locate it in the history. */
  text?: string;
};

const KINDS: Record<string, IssueCallKind> = {
  read_issue: 'read',
  read_issue_file: 'file',
  comment_issue: 'comment',
  create_issue: 'create',
  set_issue_state: 'state',
};

const ISSUE = /^#([1-9]\d*)$/;

/** The card a call is, or null when it is none. */
export function issueCall(entry: ThreadEntry): IssueCall | null {
  if ((entry.kind !== 'router.call' && entry.kind !== 'worker.call') || entry.rejected) return null;
  const content = entry.content;
  if ('builtin' in content && content.builtin === true) return null;
  const kind = Object.hasOwn(KINDS, content.tool) ? KINDS[content.tool] : undefined;
  // A Worker's write has its name first in `links`: the Issue is the `#N` among them.
  const number = entry.links.map((link) => ISSUE.exec(link)).find((match) => match !== null);
  if (!kind || !number) return null;
  const args = (content.args ?? {}) as Record<string, unknown>;
  const worker = entry.kind === 'worker.call' ? entry.from : null;
  if (kind === 'state') {
    const state = args.state;
    if (state !== 'open' && state !== 'done' && state !== 'dropped') return null;
    return { kind, n: Number(number[1]), path: null, worker, state };
  }
  const path = kind === 'file' && typeof args.path === 'string' ? args.path : null;
  return {
    kind: kind === 'file' && path === null ? 'read' : kind,
    n: Number(number[1]),
    path,
    worker,
    ...(kind === 'comment' && typeof args.text === 'string' ? { text: args.text } : {}),
  };
}

/** 「读了 #123」「读了 #123 的 plan/v1」「在 #123 留了评论」「建了 #130」. */
export function issueCallWords(call: IssueCall): string {
  switch (call.kind) {
    // A successful request can be a no-op. Show the result without claiming a transition.
    case 'state':
      return '#' + call.n + ' · ' + (call.state === 'done' ? '做完了' : call.state === 'dropped' ? '不做了' : '打开');
    case 'read':
      return `读了 #${call.n}`;
    case 'file':
      return `读了 #${call.n} 的 ${call.path}`;
    case 'comment':
      return `在 #${call.n} 留了评论`;
    case 'create':
      return `建了 #${call.n}`;
  }
}

/** What a card needs of an Issue of the project's list. */
export interface IssueRef {
  id: string;
  number: number;
  title: string;
}

/**
 * Where a card goes: the Issue numbered `n` in the project's list, which holds every Issue the project
 * has. Not in it: deleted. No list (not read yet, or not readable): not known, the card says nothing more.
 */
export type IssueTarget = { kind: 'found'; id: string; title: string } | { kind: 'gone' } | { kind: 'unknown' };

export function issueTarget(n: number, issues: readonly IssueRef[] | undefined): IssueTarget {
  if (!issues) return { kind: 'unknown' };
  const found = issues.find((issue) => issue.number === n);
  return found ? { kind: 'found', id: found.id, title: found.title } : { kind: 'gone' };
}

const TASK_VERBS: Record<string, string> = { create_task: '建了', drop_task: '不做' };

/**
 * A Worker's Task write: 「建了」 or 「不做」 and the Tasks; null for any other call, refused
 * ones included, which read on the tool line.
 */
export function workerCallLine(entry: ThreadEntry): string | null {
  if (entry.kind !== 'worker.call' || entry.rejected) return null;
  const verb = Object.hasOwn(TASK_VERBS, entry.content.tool) ? TASK_VERBS[entry.content.tool] : undefined;
  if (!verb) return null;
  const tasks = entry.links.filter((link) => /^T[1-9]\d*$/.test(link));
  return [verb, tasks.join('、')].join(' ').trimEnd();
}
