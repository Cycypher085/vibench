import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import form from '../../survey/form.json' with { type: 'json' };
import { exportTabs, toCSV, type AnswerRow } from '../worker/export.ts';
import { MIN_EXPORT_VERSION } from '../worker/export-route.ts';
import { createWorker } from '../worker/index.ts';
import { setup } from './support.ts';

const row = (id: number, version: number, answers: unknown, extra: Partial<AnswerRow> = {}): AnswerRow => ({
  id,
  created_at: '2026-12-22 08:09:10',
  form_version: version,
  answers: JSON.stringify(answers),
  suspect: 0,
  ...extra,
});
const tabs = (rows: AnswerRow[]) => {
  const [answers, options] = exportTabs(rows, form);
  assert.equal(answers.name, '答卷');
  assert.equal(options.name, '选项');
  return { answers: answers.rows, options: options.rows };
};
// One data row of the 答卷 tab as {header: cell}.
const cells = (rows: string[][], at = 1) => Object.fromEntries(rows[0].map((h, i) => [h, rows[at][i]]));

const v2 = {
  tools: ['claude-code', 'codex'],
  os: 'macos',
  machines: { mac: '1', windows: '0', linux: '2' },
  permission: 'all',
  sandbox: 'none',
};
const v5 = {
  tools: [],
  orchestration: ['none'],
  personal_agents: ['none'],
  personal_agent_intent: 'unsure',
  os: 'linux',
  machines: { mac: '0', windows: '0', linux: '3+' },
  permission: 'ask',
  sandbox: 'container',
};
const v6 = {
  ...v5,
  tools: ['codex', 'other'],
  tools_other: 'Aider',
  personal_agents: ['openclaw', 'other'],
  personal_agents_other: 'my own bot',
  message: '希望少点审批。',
};

test('the answers tab starts with a header and one row per answer, without addresses', () => {
  const { answers } = tabs([row(7, 6, v6)]);
  assert.equal(answers.length, 2);
  const [header] = answers;
  assert.deepEqual(header.slice(0, 4), ['编号', '提交时间（UTC）', '问卷版本', '是否可疑']);
  for (const q of Object.values(form.questions)) assert.ok(header.includes(q.title));
  assert.equal(header.at(-1), '留言');
  assert.deepEqual(
    header.filter((h) => h.endsWith('（其他）')),
    ['tools', 'orchestration', 'personal_agents'].map((id) => form.questions[id as 'tools'].title + '（其他）'),
  );
  const c = cells(answers);
  assert.equal(c['编号'], '7');
  assert.equal(c['提交时间（UTC）'], '2026-12-22 08:09:10');
  assert.equal(c['问卷版本'], '6');
  assert.equal(c['是否可疑'], '否');
  assert.equal(c[form.questions.tools.title], 'Codex、其他');
  assert.equal(c[form.questions.tools.title + '（其他）'], 'Aider');
  assert.equal(c[form.questions.personal_agents.title], 'OpenClaw、其他');
  assert.equal(c[form.questions.personal_agents.title + '（其他）'], 'my own bot');
  assert.equal(c['留言'], '希望少点审批。');
});

test('the suspect flag is shown as a column', () => {
  const { answers } = tabs([row(1, 6, v6, { suspect: 1 })]);
  assert.equal(cells(answers)['是否可疑'], '是');
});

test('version 2: questions the version never had stay empty, not zero', () => {
  const { answers, options } = tabs([row(2, 2, v2)]);
  const c = cells(answers);
  assert.equal(c[form.questions.tools.title], 'Claude Code、Codex');
  for (const id of ['orchestration', 'personal_agents', 'personal_agent_intent'] as const)
    assert.equal(c[form.questions[id].title], '', id);
  assert.equal(c[form.questions.machines.title], 'Mac × 1、Linux（含云服务器） × 2');
  assert.equal(c['留言'], '');
  const questions = new Set(options.slice(1).map((r) => r[2]));
  assert.ok(!questions.has(form.questions.orchestration.title));
  assert.ok(!questions.has(form.questions.personal_agents.title));
});

test('version 5: an empty array and the legacy ["none"] both read 都没用过', () => {
  const { answers, options } = tabs([row(5, 5, v5), row(6, 4, { ...v5, tools: ['none'], orchestration: [] })]);
  for (const at of [1, 2]) {
    const c = cells(answers, at);
    assert.equal(c[form.questions.tools.title], '都没用过');
    assert.equal(c[form.questions.orchestration.title], '都没用过');
  }
  // personal_agents has its own real 'none' option: it keeps the form's wording.
  assert.equal(cells(answers)[form.questions.personal_agents.title], form.questions.personal_agents.options.none);
  for (const q of ['tools', 'orchestration'] as const)
    for (const id of ['5', '6'])
      assert.deepEqual(
        options.filter((r) => r[0] === id && r[2] === form.questions[q].title),
        [[id, id === '5' ? '5' : '4', form.questions[q].title, '都没用过', '']],
      );
});

test('options tab: one row per chosen option, counts carry the number of machines', () => {
  const { options } = tabs([row(9, 6, v6)]);
  assert.deepEqual(options[0], ['编号', '问卷版本', '题目', '选项', '台数']);
  const mine = options.slice(1);
  assert.ok(mine.every((r) => r[0] === '9' && r[1] === '6' && r.length === 5));
  assert.deepEqual(
    mine.filter((r) => r[2] === form.questions.tools.title).map((r) => r[3]),
    ['Codex', '其他'],
  );
  // Zero machines is not a choice.
  assert.deepEqual(
    mine.filter((r) => r[2] === form.questions.machines.title),
    [['9', '6', form.questions.machines.title, 'Linux（含云服务器）', '3+']],
  );
  assert.deepEqual(
    mine.filter((r) => r[2] === form.questions.os.title),
    [['9', '6', form.questions.os.title, 'Linux', '']],
  );
  // Handwritten text lives only on the answers tab.
  assert.ok(!JSON.stringify(options).includes('Aider'));
});

test('an option id the current form does not know is printed as it is', () => {
  const { answers, options } = tabs([row(3, 3, { ...v2, tools: ['claude-code', 'retired-tool'], os: 'beos' })]);
  assert.equal(cells(answers)[form.questions.tools.title], 'Claude Code、retired-tool');
  assert.equal(cells(answers)[form.questions.os.title], 'beos');
  assert.ok(options.some((r) => r[3] === 'retired-tool'));
});

test('handwriting loses control characters and cannot start a formula', () => {
  const { answers } = tabs([
    row(1, 6, { ...v6, tools_other: '=HYPERLINK("http://x")', message: '\t+1\r\n-2\u0007' }),
    row(2, 6, { ...v6, tools_other: '@SUM(1)', message: '-' }),
  ]);
  const a = cells(answers, 1);
  assert.equal(a[form.questions.tools.title + '（其他）'], `'=HYPERLINK("http://x")`);
  assert.equal(a['留言'], `'+1\n-2`);
  const b = cells(answers, 2);
  assert.equal(b[form.questions.tools.title + '（其他）'], `'@SUM(1)`);
  assert.equal(b['留言'], `'-`);
});

test('a row that is not an answer object still exports as an empty row', () => {
  const { answers } = tabs([row(1, 6, null), row(2, 6, 'x'), row(3, 6, [])]);
  assert.equal(answers.length, 4);
  assert.equal(cells(answers, 2)[form.questions.tools.title], '');
});

test('CSV quotes commas, quotes and newlines and starts with a BOM', () => {
  const csv = toCSV([
    ['a', 'b,c'],
    ['"q"', 'x\ny'],
  ]);
  assert.equal(csv, '﻿a,"b,c"\r\n"""q""","x\ny"\r\n');
});

// Property: whatever is in a row, no cell carries its address or its digest, and no cell can start a formula.
test('property (seed 20261222): no address or digest in any cell, no formula-leading cell', () => {
  let seed = 20261222;
  const next = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const pick = <T>(xs: readonly T[]) => xs[next(xs.length)];
  const lead = ['=', '+', '-', '@', '\t', '\r', ' ', '', 'a', '中', '\n='];
  const text = () => {
    const body = Array.from({ length: next(12) }, () =>
      pick(['x', '=', '+', '-', '@', '\t', '\r', '\n', 'é', '1', ' ', '\u0001', '\u0085']),
    ).join('');
    return pick(lead) + body;
  };
  for (let i = 0; i < 400; i++) {
    const email = `u${i}.${next(1e6)}@mail${next(99)}.invalid`;
    const emailKey = createHash('sha256').update(email).digest('hex');
    const answers: Record<string, unknown> = {};
    for (const [id, q] of Object.entries(form.questions)) {
      if (next(5) === 0) continue;
      const ids = [...Object.keys(q.options), 'unknown-' + next(9)];
      if (q.type === 'counts')
        answers[id] = Object.fromEntries(Object.keys(q.options).map((k) => [k, pick(form.counts)]));
      else if (q.type === 'multi') {
        answers[id] = ids.filter(() => next(3) === 0);
        if (next(3) === 0) answers[id + '_other'] = text();
      } else answers[id] = pick(ids);
    }
    if (next(2)) answers.message = text();
    const rows = [
      row(i + 1, 1 + next(8), answers, { suspect: next(2), email, email_key: emailKey } as Partial<AnswerRow>),
    ];
    for (const tab of exportTabs(rows, form))
      for (const r of tab.rows)
        for (const cell of r) {
          assert.equal(typeof cell, 'string');
          assert.ok(!cell.includes(email) && !cell.includes(emailKey), 'address leaked');
          assert.ok(!/^[=+\-@\t\r]/.test(cell), JSON.stringify(cell));
        }
  }
});

test('property (seed 20261222): opt-in adds only a formula-safe final email column', () => {
  let seed = 20261222;
  for (let i = 0; i < 100; i++) {
    seed = (seed * 16807) % 2147483647;
    const email = `${['+', '-', '=', ''][i % 4]}user${seed}@example.invalid`;
    const email_key = createHash('sha256').update(email).digest('hex');
    const rows = [{ ...row(i, 7, v6), email, email_key }];
    const [answers, options] = exportTabs(rows, form, { email: true });
    const plain = tabs(rows);
    assert.deepEqual(answers.rows[0], [...plain.answers[0], '邮箱']);
    assert.deepEqual(answers.rows[1].slice(0, -1), plain.answers[1]);
    assert.deepEqual(options.rows, plain.options);
    assert.equal(answers.rows[1].at(-1)!.replace(/^'/, ''), email);
    for (const cell of [...answers.rows, ...options.rows].flat()) {
      assert.ok(!cell.includes(email_key));
      assert.doesNotMatch(cell, /^[=+\-@\t\r]/);
    }
  }
});

// The endpoint. A fixed token; the Worker only ever sees its SHA-256.
const token = 'ab'.repeat(32);
const hash = createHash('sha256').update(token).digest('hex');
const call = (
  a: ReturnType<typeof setup>,
  init: { method?: string; auth?: string | null; path?: string; body?: string } = {},
) =>
  createWorker(a.settings).fetch(
    new Request('https://survey.invalid' + (init.path ?? '/survey/export'), {
      method: init.method ?? 'POST',
      headers: {
        'content-type': 'application/json',
        ...(init.auth === null ? {} : { authorization: init.auth ?? 'Bearer ' + token }),
      },
      body: init.method === 'GET' ? undefined : (init.body ?? '{}'),
    }),
    // A browser-less caller: no origin header, and no rate-limit binding.
    a.env as never,
  );
function fixture() {
  const a = setup(form.version, 'public');
  const add = (version: number, answers: object, email: string) =>
    a.sql
      .prepare('INSERT INTO answers(form_version,email,answers,suspect,email_key) VALUES(?,?,?,?,?) RETURNING id')
      .get(version, email, JSON.stringify(answers), version === 7 ? 1 : 0, 'key-' + email) as { id: number };
  const old = add(5, v5, 'old@example.invalid');
  const first = add(MIN_EXPORT_VERSION, v6, 'first@example.invalid');
  const second = add(7, { ...v6, message: 'second' }, 'second@example.invalid');
  return { a, old, first, second };
}

test('export route is closed unless the token hash is configured and the token matches', async () => {
  const { a } = fixture();
  const reply = async (r: Response) => [r.status, await r.text(), r.headers.get('cache-control')];
  const closed = [404, '', 'no-store'];
  // No secret configured: the same answer whatever is sent.
  assert.deepEqual(await reply(await call(a)), closed);
  assert.deepEqual(await reply(await call(a, { auth: null })), closed);
  Object.assign(a.env, { EXPORT_TOKEN_HASH: hash });
  assert.deepEqual(await reply(await call(a, { auth: null })), closed);
  assert.deepEqual(await reply(await call(a, { auth: 'Bearer ' + 'cd'.repeat(32) })), closed);
  assert.deepEqual(await reply(await call(a, { auth: 'Bearer nope' })), closed);
  assert.deepEqual(await reply(await call(a, { auth: token })), closed);
  assert.deepEqual(await reply(await call(a, { auth: 'Bearer ' + hash })), closed);
  // A badly formed hash in the secret never opens the route either.
  Object.assign(a.env, { EXPORT_TOKEN_HASH: 'x' });
  assert.deepEqual(await reply(await call(a)), closed);
});

test('export route: only POST, and answers from v6 and addresses from v7', async () => {
  const { a, old, first, second } = fixture();
  Object.assign(a.env, { EXPORT_TOKEN_HASH: hash });
  for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await call(a, { method })).status, 405);
  assert.equal((await call(a, { path: '/survey/export?x=1' })).status, 400);
  const res = await call(a);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['version', 'generatedAt', 'tabs']);
  assert.equal(body.version, 1);
  assert.equal(new Date(body.generatedAt).toISOString(), body.generatedAt);
  assert.deepEqual(
    body.tabs.map((t: { name: string }) => t.name),
    ['答卷', '选项'],
  );
  const ids = body.tabs[0].rows.slice(1).map((r: string[]) => r[0]);
  assert.deepEqual(ids, [String(first.id), String(second.id)]);
  assert.ok(!ids.includes(String(old.id)));
  assert.ok(
    body.tabs[0].rows.slice(1).some((r: string[]) => r[3] === '是'),
    'suspect answers are exported and marked',
  );
  const text = JSON.stringify(body);
  assert.deepEqual(
    body.tabs[0].rows.map((r: string[]) => r.at(-1)),
    ['邮箱', '', 'second@example.invalid'],
  );
  assert.doesNotMatch(text, /old@|first@|key-/);
  assert.doesNotMatch(JSON.stringify(body.tabs[1]), /@|邮箱/);
  assert.equal(MIN_EXPORT_VERSION, 6);
});

test('export route: a deleted answer is gone from the next response', async () => {
  const { a, first, second } = fixture();
  Object.assign(a.env, { EXPORT_TOKEN_HASH: hash });
  const ids = async () =>
    ((await (await call(a)).json()) as { tabs: { rows: string[][] }[] }).tabs[0].rows.slice(1).map((r) => r[0]);
  assert.deepEqual(await ids(), [String(first.id), String(second.id)]);
  a.sql.prepare('DELETE FROM answers WHERE id=?').run(first.id);
  assert.deepEqual(await ids(), [String(second.id)]);
});

test('export route gates addresses in SQL and excludes digests and member columns', async () => {
  const { a } = fixture();
  Object.assign(a.env, { EXPORT_TOKEN_HASH: hash });
  const seen: string[] = [];
  const prepare = a.env.DB.prepare;
  a.env.DB.prepare = (sql: string) => (seen.push(sql), prepare(sql));
  assert.equal((await call(a)).status, 200);
  assert.equal(seen.length, 1);
  assert.equal(
    seen[0],
    "SELECT id,created_at,form_version,answers,suspect,CASE WHEN form_version>=? THEN email ELSE '' END AS email FROM answers WHERE form_version>=? ORDER BY id",
  );
});

test('export route keeps the usual request limits and does not touch other state', async () => {
  const { a } = fixture();
  Object.assign(a.env, { EXPORT_TOKEN_HASH: hash });
  const state = () => JSON.stringify(a.all('SELECT * FROM answers ORDER BY id'));
  const before = state();
  const counts = () => a.all('SELECT (SELECT count(*) FROM mail_jobs) j, (SELECT count(*) FROM members) m')[0];
  const jobs = counts();
  const headers = { authorization: 'Bearer ' + token };
  const send = (type: string, body: string) =>
    createWorker(a.settings).fetch(
      new Request('https://survey.invalid/survey/export', {
        method: 'POST',
        headers: { ...headers, 'content-type': type },
        body,
      }),
      a.env as never,
    );
  assert.equal((await send('text/plain', '{}')).status, 415);
  assert.equal((await send('application/json', ' '.repeat(8193))).status, 413);
  assert.equal((await send('application/json', '{')).status, 400);
  assert.equal((await send('application/json', '{}')).status, 200);
  assert.equal(state(), before);
  assert.deepEqual(counts(), jobs);
  assert.equal(a.sent.length, 0);
});
