import type { WorkerView } from './coordinator-view.ts';

// The candidates of the Router's input (kb/plans/coordinator/web.md P8): an `@` at the very start of the
// words, with the caret in that stretch, lists the active Workers whose names start with what follows it.
// Only the start counts, because only an `@name` there goes straight to a Worker. This only says when to
// offer names: whom the words go to is the Server's to say.

/** Where the stretch at the start ends: the first whitespace, or the end of the words. */
function stretchEnd(text: string): number {
  const found = /\s/u.exec(text);
  return found ? found.index : text.length;
}

/**
 * What the `@` at the start of `text` is followed by up to the first whitespace, while `caret` is in that
 * stretch (right after the `@` up to its end); null otherwise.
 */
export function mentionQuery(text: string, caret: number): string | null {
  if (!text.startsWith('@')) return null;
  const end = stretchEnd(text);
  return caret >= 1 && caret <= end ? text.slice(1, end) : null;
}

/**
 * The stretch at the start replaced by `head` (an `@name`, a command) and a space, not another one when
 * whitespace follows; the caret after it.
 */
export function fillStart(text: string, head: string): { text: string; caret: number } {
  const rest = text.slice(stretchEnd(text));
  if (/^\s/u.test(rest)) return { text: head + rest, caret: head.length + 1 };
  return { text: `${head} ${rest}`, caret: head.length + 1 };
}

/** The active Workers whose names start with `query`, in the order given. */
export function mentionCandidates(
  workers: readonly Pick<WorkerView, 'name' | 'role' | 'status'>[],
  query: string,
): { name: string; role: string | null }[] {
  return workers
    .filter((worker) => worker.status === 'active' && worker.name.startsWith(query))
    .map(({ name, role }) => ({ name, role }));
}

// A `/` at the very start lists what can be asked by a command, the same way (kb/plans/2026-12-16-recap.html
// 「在输入框里发 /recap」). Whether the words are one is the Server's to say as well.

export interface SlashCommand {
  name: string;
  about: string;
}

const COMMANDS: readonly SlashCommand[] = [
  { name: '/recap', about: '总结你上次发消息之后的事。后面可以写从什么时候开始' },
];

/** The commands the stretch at the start can still become; none once one is typed in full, or past the stretch. */
export function slashCandidates(text: string, caret: number): readonly SlashCommand[] {
  const end = stretchEnd(text);
  if (!text.startsWith('/') || caret < 1 || caret > end) return [];
  const typed = text.slice(0, end);
  return COMMANDS.filter(({ name }) => name !== typed && name.startsWith(typed));
}
