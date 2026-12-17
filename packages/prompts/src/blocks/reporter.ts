import type { ResultPayload } from '@vibench/protocol';

// What the Reporter's prompt shows of the session it reports on (reporterValues in the server): its
// last replies, each cut to its end, where a file is usually named, its last tool calls, and what kind
// of session it is.

/** What the side agent reads of a session: its last replies, each cut to its end, and its last tool calls. */
export const LOCATOR_REPLIES = 3;
export const LOCATOR_REPLY_CHARS = 4000;
export const LOCATOR_TOOLS = 40;
export const NO_REPLIES = '(no replies)';
export const NO_TOOL_CALLS = '(no tool calls)';

/** A reply as the side agent reads it: whole, or its last characters after an ellipsis. */
function replyEnd(text: string): string {
  const characters = [...text];
  return characters.length > LOCATOR_REPLY_CHARS ? `…${characters.slice(-LOCATOR_REPLY_CHARS).join('')}` : text;
}

/** {{lastReplies}}: the replies, oldest first, each in a reply tag. */
export function reporterReplies(texts: string[]): string {
  const replies = texts.map((text) => `<reply>\n${replyEnd(text)}\n</reply>`);
  return replies.length ? replies.join('\n') : NO_REPLIES;
}

/** {{recentTools}}: one line for each tool call, oldest first: its name and its key parameter. */
export function reporterTools(
  calls: { name: string; summary: string }[],
  more?: { total: number; command: string },
): string {
  const tools = calls.map((call) => (call.summary ? `${call.name} ${call.summary}` : call.name));
  if (more && more.total > calls.length)
    tools.unshift(
      `Showing the last ${calls.length} of ${more.total} tool calls. Before reporting development none, read all tool calls for this completed turn: ${more.command}`,
    );
  return tools.length ? tools.join('\n') : NO_TOOL_CALLS;
}

/** {{sessionKind}}: what the Reporter calls the session. */
export function sessionKind(session: { source: string; purpose: string | null }): string {
  return session.source === 'review'
    ? 'Code Review session'
    : session.source === 'verification'
      ? 'verification session'
      : session.source === 'merge'
        ? 'merge session'
        : session.purpose === 'planning'
          ? 'planning session'
          : session.purpose === 'design'
            ? 'design session'
            : 'working session';
}

export type GitChanges = ResultPayload<'repo.changes'> | { error: string };
export type TurnWindow = { from: string; to: string };

export function turnChanges(timeWindow: TurnWindow | null, changes?: GitChanges): string {
  const lines = timeWindow ? [`Turn window: ${timeWindow.from} to ${timeWindow.to}`] : [];
  if (!changes) return [...lines, 'Git changes were not queried for this preview.'].join('\n');
  if ('error' in changes)
    return [...lines, `Git changes unavailable: ${changes.error}. Use this turn’s tool calls and replies.`].join('\n');
  lines.push('Commits during this turn:');
  if (!changes.commits.length) lines.push('(none)');
  for (const c of changes.commits) {
    lines.push(`${c.commit.slice(0, 8)} ${c.committedAt.replace(/\.\d{3}Z$/, 'Z')} ${c.subject}`);
    lines.push(...c.files.map((f) => `  ${f.status} ${f.path}`));
    if (c.moreFiles) lines.push(`  and ${c.moreFiles} more files`);
  }
  if (changes.moreCommits) lines.push(`and ${changes.moreCommits} more commits`);
  lines.push('Uncommitted changes now:', ...changes.uncommitted.map((f) => `${f.status} ${f.path}`));
  if (!changes.uncommitted.length) lines.push('(none)');
  if (changes.moreUncommitted) lines.push(`and ${changes.moreUncommitted} more files`);
  lines.push(
    'Use the tool calls and replies to attribute changes to this turn: uncommitted work may be older and someone else may have committed during the window. If this turn changed project code or configuration, report development done or unfinished. Documentation, research and design alone are development none. If git shows no changes, use the development rules above.',
  );
  return lines.join('\n');
}
