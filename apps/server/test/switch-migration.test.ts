import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { asCommands } from '@vibench/sessions';
import { describe, expect, it } from '@vibench/test-kit';
import { openDatabase } from '../src/db/client.ts';
import { startedBy, given } from './support/engine.ts';
import { type TestServer, startFileTestServer } from './support/harness.ts';
import { LEGACY_HTTP, type LegacyRead, legacyDbCopy, legacyIds, readLegacy } from './support/legacy-db.ts';

// The switch's migration (第 6 期 B9, issue-on-sessions.md 问题 3「切换时写定」「每步的交付和验」B9) on the old
// database kept for it: what it writes final, and what the Server answers for the sessions from before it, against
// what the old module answered for the same file (legacy-sessions.http.json, recorded before it was deleted).

const SWITCH = '20261210111654_issue_sessions_switch';
const MIGRATION = join(import.meta.dirname, '..', 'drizzle', SWITCH, 'migration.sql');
const SELECTION = { agent: 'claude', model: 'claude-opus-5-5' };
const ISSUE = {
  working: 'iss_01M9EXRJXFXD95D1ET4FVH8MVZ',
  paused: 'iss_01M9EXRJY6B0NW7QEX2JQWHRJB',
  detached: 'iss_01M9EXRJZQYPN59NQCBPGWPWYG',
  plan: 'iss_01M9EXRK10H8C3KNDAHFY25WSD',
  failed: 'iss_01M9EXRK1QEMGFBK9TBVX7CE59',
  limited: 'iss_01M9EXRK27J7CKPMKD19RJQXTD',
};
const PLAN_ITEM = 'ii_01M9EXRK1B6M3QNJD22242AWH8';

interface Migrated {
  server: TestServer;
  path: string;
  ids: ReturnType<typeof legacyIds>;
  changed: Record<string, number>;
}

async function migrated(): Promise<Migrated> {
  const path = legacyDbCopy();
  const ids = legacyIds(path);
  let changed: Record<string, number> = {};
  const logger = {
    info: (message: string, fields?: { migration?: string; changed?: Record<string, number> }) => {
      if (message === 'migration changed rows' && fields?.migration === SWITCH && fields.changed) changed = fields.changed;
    },
    warn: () => {},
    error: () => {},
  };
  const server = await startFileTestServer(path, {}, undefined, {
    openDatabase: (file) => openDatabase(file, { logger: logger as never, backup: false }),
  });
  server.clock.freeze();
  return { server, path, ids, changed };
}

const sessionOf = (m: Migrated, issueId: string) => m.ids.sessions.find((row) => row.issueId === issueId)!.id;
const one = (m: Migrated, sql: string, ...args: string[]) =>
  m.server.runtime.db.$client.prepare(sql).all(...args) as Record<string, any>[];
const refusal = (response: { status: number; body: { error?: { code: string } } }) => [
  response.status,
  response.body.error?.code,
];

describe('切换的迁移', () => {
  it('写定四样：在跑的会话记成丢失，在路上的消息和回答记成不确定，等着的提问和权限请求记成已取消；再跑一遍什么也不改', async () => {
    const m = await migrated();

    expect(m.changed).toEqual({ interrupted_lost: 6, messages_unknown: 1, answers_unknown: 1, requests_cancelled: 3 });
    expect(one(m, "select count(*) as n from sessions where status in ('starting', 'running')")[0]!.n).toBe(0);
    expect(
      one(m, 'select status, endReason, turnActive, release from sessions where id = ?', sessionOf(m, ISSUE.working)),
    ).toEqual([{ status: 'interrupted', endReason: 'lost', turnActive: 0, release: null }]);
    expect(
      one(
        m,
        "select json_extract(data, '$.delivery') as delivery, json_extract(data, '$.error') as error from session_items where kind = 'user_message' order by id",
      ).filter((row) => row.delivery === 'unknown'),
    ).toEqual([
      { delivery: 'unknown', error: '等待 Dispatcher 答复超时' },
      { delivery: 'unknown', error: 'Server 重启，不确定这条消息有没有送到 claude' },
    ]);
    expect(
      one(
        m,
        "select requestId, json_extract(data, '$.state') as state, json_extract(data, '$.answerDelivery') as answer from session_items where kind = 'request' order by requestId",
      ),
    ).toEqual([
      { requestId: 'req_answering', state: 'cancelled', answer: 'unknown' },
      { requestId: 'req_detached', state: 'cancelled', answer: null },
      { requestId: 'req_plan', state: 'pending', answer: null },
      { requestId: 'req_write', state: 'cancelled', answer: null },
    ]);
    expect(one(m, "select name from sqlite_master where name = 'session_events'")).toEqual([]);

    // The four writes again, on what they left: nothing more to write.
    const writes = readFileSync(MIGRATION, 'utf8')
      .split('--> statement-breakpoint')
      .filter((s) => s.includes('UPDATE'));
    expect(writes).toHaveLength(4);
    const again = new DatabaseSync(m.path);
    expect(writes.map((statement) => Number(again.prepare(statement).run().changes))).toEqual([0, 0, 0, 0]);
    again.close();
  });

  it('升级前的会话经 HTTP 读出来和升级前一样，只差只读的几项和写定的几行', async () => {
    const m = await migrated();
    const before = JSON.parse(readFileSync(LEGACY_HTTP, 'utf8')) as Record<string, LegacyRead>;

    const after = await readLegacy(m.server, m.ids);

    expect(Object.keys(after)).toEqual(Object.keys(before));
    for (const issueId of Object.keys(before)) {
      const was = before[issueId]!;
      const now = after[issueId]!;
      const sessionsNow = [
        (now.issue as any).session,
        ...(now.issue as any).sessions,
        ...Object.values(now.sessions).map((s) => s.session),
      ];
      for (const session of sessionsNow) expect(session).toMatchObject(READ_ONLY);
      expect(normalized(now, was)).toEqual(normalized(was, was));
    }
  });

  it('写的入口一律 session_read_only，不留命令', async () => {
    const m = await migrated();
    await m.server.connectDispatcher();
    const base = `/api/sessions/${sessionOf(m, ISSUE.paused)}`;

    const writes = await Promise.all([
      m.server.api.post(`${base}/messages`, { text: '接着做' }),
      m.server.api.post(`${base}/resume`, { text: '接着做' }),
      m.server.api.post(`/api/sessions/${sessionOf(m, ISSUE.detached)}/requests/req_detached/answer`, {
        answers: [{ question: 0, labels: ['a'] }],
      }),
      m.server.api.post(`${base}/compact`, {}),
      m.server.api.post(`${base}/interrupt`, {}),
      m.server.api.post(`${base}/release`, {}),
      m.server.api.post(`${base}/continue`, {}),
      m.server.api.post(`${base}/report`, {}),
    ]);

    expect(writes.map(refusal)).toEqual(Array(writes.length).fill([409, 'session_read_only']));
    expect(m.server.runtime.db.select().from(asCommands).all()).toEqual([]);
  });

  it('待审阅的 plan：发回被拒，能执行，开出一条新会话', async () => {
    const m = await migrated();
    const dispatcher = await m.server.connectDispatcher();
    const version = `/api/issues/${ISSUE.plan}/items/${PLAN_ITEM}/versions/1`;

    expect(refusal(await m.server.api.post(`${version}/revise`, { annotations: [], comment: '再想想' }))).toEqual([
      409,
      'session_read_only',
    ]);
    const executed = await startedBy(m.server, m.server.api.post(`${version}/execute`, SELECTION), dispatcher);

    expect(executed.status).toBe(200);
    const sessions = one(m, 'select id from sessions where issueId = ? order by createdAt', ISSUE.plan);
    expect(sessions).toHaveLength(2);
    expect((await m.server.api.get(`/api/sessions/${sessions[1]!.id}`)).body.session.readOnly).toBeNull();
  });

  it('出错和等额度的 Issue 点重试：各开出一条新会话，第一条消息是原来的，previousSessionId 指旧的', async () => {
    const m = await migrated();
    const dispatcher = await m.server.connectDispatcher();

    for (const issueId of [ISSUE.failed, ISSUE.limited]) {
      const old = one(m, 'select id, prompt from sessions where issueId = ?', issueId)[0]!;
      const started = await startedBy(m.server, m.server.api.post(`/api/issues/${issueId}/start`, {}), dispatcher);

      expect(started.body).toMatchObject({ startError: null, issue: { run: { status: 'running' } } });
      const fresh = one(m, 'select id, previousSessionId from sessions where issueId = ? and id <> ?', issueId, old.id);
      expect(fresh).toEqual([{ id: expect.any(String), previousSessionId: old.id }]);
      expect(given(dispatcher, fresh[0]!.id)[0]?.text).toBe(old.prompt);
    }
  });

  it('在升级前的 Issue 里新建会话', async () => {
    const m = await migrated();
    const dispatcher = await m.server.connectDispatcher();

    const created = await startedBy(
      m.server,
      m.server.api.post(`/api/issues/${ISSUE.paused}/sessions`, {
        goal: '接着做',
        templateId: 'blank',
        name: 'next',
        prompt: '接着做',
        ...SELECTION,
      }),
      dispatcher,
    );

    expect(created.status).toBe(200);
    expect(one(m, 'select count(*) as n from sessions where issueId = ?', ISSUE.paused)[0]!.n).toBe(2);
  });

  it('删除升级前的会话：业务行和 session_items 里它的条目都没了，代理里没有命令', async () => {
    const m = await migrated();
    const sessionId = sessionOf(m, ISSUE.paused);

    expect((await m.server.api.delete(`/api/sessions/${sessionId}`)).status).toBe(200);

    expect(one(m, 'select id from sessions where id = ?', sessionId)).toEqual([]);
    expect(one(m, 'select id from session_items where sessionId = ?', sessionId)).toEqual([]);
    expect(m.server.runtime.db.select().from(asCommands).all()).toEqual([]);
  });

  it('删掉升级前会话交的 plan 的版本，再删整份 plan：不报错，session_items 不改，条目读出来是已取消', async () => {
    const m = await migrated();
    const sessionId = sessionOf(m, ISSUE.plan);
    const rows = () =>
      one(m, 'select id, data, updatedAt from session_items where sessionId = ? order by id', sessionId);
    const kept = rows();

    expect((await m.server.api.delete(`/api/issues/${ISSUE.plan}/items/${PLAN_ITEM}/versions/1`)).status).toBe(200);
    const left = one(m, 'select id from issue_items where id = ?', PLAN_ITEM);
    if (left.length)
      expect((await m.server.api.delete(`/api/issues/${ISSUE.plan}/items/${PLAN_ITEM}`)).status).toBe(200);

    expect(one(m, 'select id from issue_items where id = ?', PLAN_ITEM)).toEqual([]);
    expect(rows()).toEqual(kept);
    expect((await m.server.api.get(`/api/sessions/${sessionId}/requests/req_plan`)).body.item.state).toBe('cancelled');
    // Nothing waits for it any more: the issue's attention on the plan went with it.
    expect((await m.server.api.get(`/api/issues/${ISSUE.plan}`)).body.issue.run.attention).toBeNull();
  });
});

/** What a session from before the switch reads as, whatever it was (问题 3「只读的会话在 HTTP 上是什么样」). */
const READ_ONLY = {
  readOnly: 'legacy',
  canResume: false,
  paused: false,
  busy: false,
  retrying: null,
  waitingForUser: null,
  waitingRequestId: null,
  compaction: null,
  usageLimit: null,
  backgroundStop: null,
  promptCacheExpiresAt: null,
  pendingInputs: [],
};

/**
 * A read with what the switch may change taken out: the read-only fields of every session (checked above), and
 * what the migration wrote final, judged by the read before it (`was`): a session that was starting or running
 * (now interrupted, lost), a question or permission request that was pending (now cancelled, also on its activity).
 */
function normalized(read: LegacyRead, was: LegacyRead): unknown {
  const written = new Set<string>();
  const cancelled = new Set<string>();
  const unknown = new Set<number>();
  for (const s of Object.values(was.sessions)) {
    if (['starting', 'running'].includes((s.session as any).status)) written.add((s.session as any).id);
    for (const [requestId, item] of Object.entries(s.requests))
      if ((item as any).state === 'pending' && (item as any).request?.kind !== 'plan') cancelled.add(requestId);
    // The old module wrote these at its start, the recording's moment; the migration at its own.
    for (const page of s.pages as any[])
      for (const view of page.items) if (view.kind === 'user_message' && view.delivery === 'unknown') unknown.add(view.id);
  }
  const session = (view: any) => {
    const out = { ...view };
    for (const key of Object.keys(READ_ONLY)) delete out[key];
    if (written.has(view.id)) {
      expect(view.status === 'interrupted' || view.status === 'running' || view.status === 'starting').toBe(true);
      delete out.status;
      delete out.endReason;
      delete out.updatedAt;
    }
    return out;
  };
  const item = (view: any) => {
    if (view?.kind === 'user_message' && unknown.has(view.id)) return { ...view, updatedAt: undefined };
    if (!view?.requestId || !cancelled.has(view.requestId)) return view;
    const { state: _state, updatedAt: _updatedAt, ...rest } = view;
    return rest;
  };
  const items = (list: any[]) => list.map(item);
  const issue = read.issue as any;
  return {
    issue: { ...issue, session: issue.session && session(issue.session), sessions: issue.sessions.map(session) },
    items: read.items,
    activities: (read.activities as any[]).map((a) =>
      a.data?.requestId && cancelled.has(a.data.requestId)
        ? { ...a, updatedAt: undefined, subject: { ...a.subject, state: undefined } }
        : unknown.has(a.sessionItemId)
          ? { ...a, updatedAt: undefined }
          : a,
    ),
    sessions: Object.fromEntries(
      Object.entries(read.sessions).map(([id, s]) => [
        id,
        {
          session: session(s.session),
          latest: { ...(s.latest as any), items: items((s.latest as any).items) },
          pages: s.pages.map((page: any) => ({ ...page, items: items(page.items) })),
          requests: Object.fromEntries(Object.entries(s.requests).map(([r, v]) => [r, item(v)])),
        },
      ]),
    ),
  };
}
