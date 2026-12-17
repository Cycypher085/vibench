import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import type { Issue } from '@vibench/http';
import { type TestServer, removeAfter } from './harness.ts';

// The old database kept for the switch (第 6 期 B8a, B9): legacy-sessions.sqlite.gz, and what the Server answered
// over HTTP for it before the switch (legacy-sessions.http.json, recorded with the old module, B9 deleted it).

const LEGACY_DB = join(import.meta.dirname, '..', 'fixtures', 'legacy-sessions.sqlite.gz');
export const LEGACY_HTTP = join(import.meta.dirname, '..', 'fixtures', 'legacy-sessions.http.json');

/** The fixture unpacked into a file of its own (removed after the test). */
export function legacyDbCopy(): string {
  const dir = removeAfter(mkdtempSync(join(tmpdir(), 'vibench-legacy-db-')));
  const path = join(dir, 'legacy.sqlite');
  writeFileSync(path, gunzipSync(readFileSync(LEGACY_DB)));
  return path;
}

export interface LegacyRead {
  issue: unknown;
  items: unknown;
  activities: unknown;
  sessions: Record<string, LegacySessionRead>;
}

interface LegacySessionRead {
  session: unknown;
  /** The latest page, as the timeline opens. */
  latest: unknown;
  /** Every item, page by page from the start. */
  pages: unknown[];
  requests: Record<string, unknown>;
}

/** The ids of the fixture's issues and sessions, from the file itself. */
export function legacyIds(path: string): { issues: string[]; sessions: { id: string; issueId: string }[] } {
  const db = new DatabaseSync(path, { readOnly: true });
  const issues = (db.prepare('select id from issues order by id').all() as { id: string }[]).map((row) => row.id);
  const sessions = db.prepare('select id, issueId from sessions order by id').all() as {
    id: string;
    issueId: string;
  }[];
  db.close();
  return { issues, sessions };
}

/** Read the current API through the field paths of the original HTTP recording, including its version. */
function legacyIssue({ state, planned, run, board, revision, ...issue }: Issue) {
  return { ...issue, ...run, categoryId: board.categoryId, updatedAt: revision };
}

/** Everything the Web reads for the fixture's issues and sessions, keyed by issue id. */
export async function readLegacy(
  server: TestServer,
  ids: ReturnType<typeof legacyIds>,
): Promise<Record<string, LegacyRead>> {
  const out: Record<string, LegacyRead> = {};
  for (const issueId of ids.issues) {
    const read: LegacyRead = {
      issue: legacyIssue((await ok(server, `/api/issues/${issueId}`)).issue),
      items: (await ok(server, `/api/issues/${issueId}/items`)).items,
      activities: (await ok(server, `/api/issues/${issueId}/activities`)).activities,
      sessions: {},
    };
    for (const { id } of ids.sessions.filter((row) => row.issueId === issueId))
      read.sessions[id] = await readSession(server, id);
    out[issueId] = read;
  }
  return out;
}

async function readSession(server: TestServer, id: string): Promise<LegacySessionRead> {
  const session = (await ok(server, `/api/sessions/${id}`)).session;
  const latest = await ok(server, `/api/sessions/${id}/items`);
  const pages: unknown[] = [];
  const requests: Record<string, unknown> = {};
  let after = 0;
  for (;;) {
    const page = await ok(server, `/api/sessions/${id}/items?limit=5&after=${after}`);
    pages.push(page);
    for (const item of page.items)
      if (item.requestId)
        requests[item.requestId] = (await ok(server, `/api/sessions/${id}/requests/${item.requestId}`)).item;
    if (page.items.length === 0 || !page.hasMore) break;
    after = page.items.at(-1).id;
  }
  return { session, latest, pages, requests };
}

async function ok(server: TestServer, path: string): Promise<any> {
  const response = await server.api.get(path);
  if (response.status !== 200) throw new Error(`${path}: ${response.status} ${JSON.stringify(response.body)}`);
  return response.body;
}
