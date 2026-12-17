import { posix } from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { itemTable } from './items.ts';
import type { AdapterRegistry } from '../../agents/registry.ts';
import { LOCATOR_REPLIES } from '@vibench/prompts';
import type { SessionRow } from '../views.ts';

/** Only summaries written, edited or named by this session can be adopted. */
export function namedBySession(db: Db, registry: AdapterRegistry, session: SessionRow, path: string): boolean {
  const file = posix.join(session.cwd, path);
  const adapter = registry.get(session.agent);
  const items = itemTable(db, session.id);
  const calls = db
    .select({ data: items.data, detail: items.detail })
    .from(items)
    .where(and(eq(items.sessionId, session.id), eq(items.kind, 'tool_call')))
    .all();
  for (const call of calls) {
    if (call.data.kind !== 'tool_call') continue;
    const traces = adapter.fileTraces?.(call.data.name, call.detail?.input ?? {});
    if (traces?.paths.some((written) => posix.resolve(session.cwd, written) === file)) return true;
    if (traces?.commands.some((command) => mentions(command, session.cwd, path))) return true;
  }
  const replies = db
    .select({ data: items.data })
    .from(items)
    .where(and(eq(items.sessionId, session.id), eq(items.kind, 'assistant_text')))
    .orderBy(desc(items.id))
    .limit(LOCATOR_REPLIES)
    .all();
  return replies.some((reply) => reply.data.kind === 'assistant_text' && mentions(reply.data.text, session.cwd, path));
}

/** A character a path goes on with: next to a match it means the text names another, longer path. */
const PATH_CHARACTER = /[A-Za-z0-9_~@+/-]/;

/**
 * Whether the text names the file at path (relative to cwd), absolute, relative or as ./path: with
 * no path character right before it or after it, so that other/kb/x.md and kb/x.md.bak do not name
 * kb/x.md. A full stop after it may end the sentence.
 */
function mentions(text: string, cwd: string, path: string): boolean {
  return [posix.join(cwd, path), `./${path}`, path].some((written) => {
    for (let at = text.indexOf(written); at >= 0; at = text.indexOf(written, at + 1)) {
      const before = text[at - 1] ?? ' ';
      const after = text.slice(at + written.length, at + written.length + 2);
      if (PATH_CHARACTER.test(before) || before === '.') continue;
      if (PATH_CHARACTER.test(after[0] ?? ' ') || (after[0] === '.' && PATH_CHARACTER.test(after[1] ?? ' '))) continue;
      return true;
    }
    return false;
  });
}

