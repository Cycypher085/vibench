import { expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { fc } from './support/property.ts';
import { coordinatorProject, started } from './support/coordinator.ts';
import { parseLabels } from '../src/domain/work-report/parse.ts';

it('takes the last valid known line and flags long or uncertain titles', () => {
  expect(
    parseLabels('- C: old\n* C：new\n• T1？: unsure\nR1 ' + '长'.repeat(25) + '\nT2 unknown\nC ', [
      'C',
      'T1',
      'R1',
      'T3',
    ]),
  ).toEqual({
    labels: new Map([
      ['C', { text: 'new', check: false }],
      ['T1', { text: 'unsure', check: true }],
      ['R1', { text: '长'.repeat(25), check: true }],
    ]),
    missing: ['T3'],
  });
});
it('treats trailing question marks as review flags, preserving internal punctuation', () => {
  expect(parseLabels('R1 develop?\nT1：如何？继续 ？  \nC ?\nR2 a?b', ['R1', 'T1', 'C', 'R2'])).toEqual({
    labels: new Map([
      ['R1', { text: 'develop', check: true }],
      ['T1', { text: '如何？继续', check: true }],
      ['R2', { text: 'a?b', check: false }],
    ]),
    missing: ['C'],
  });
});
it('round trips titles, accounting exactly for missing lines among noise', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.tuple(
          fc.string().map((s) => s.trim().replace(/[?？]$/, '标题') || '标题'),
          fc.boolean(),
          fc.string(),
          fc.constantFrom('', '?', '？'),
        ),
      ),
      (rows) => {
        const ids = rows.map((_, i) => 'T' + (i + 1));
        for (const all of [true, false]) {
          const lines = rows.flatMap(([title, keep, noise, marker], i) =>
            all || keep ? [ids[i] + ' ' + title + marker, '#' + noise] : ['#' + noise],
          );
          const { labels, missing } = parseLabels(lines.join('\n'), ids);
          expect(missing).toEqual(ids.filter((_, i) => !all && !rows[i]![1]));
          expect([...labels].map(([id, label]) => [id, label.text])).toEqual(
            rows.flatMap(([title, keep], i) => (all || keep ? [[ids[i], title]] : [])),
          );
        }
      },
    ),
  );
});

async function setup() {
  const { server, dispatcher, host, project, user, coordinators } = await coordinatorProject();
  const id = await host.create(project.id, user);
  const api = server.api,
    path = '/api/coordinators/' + id;
  await api.post(path + '/messages', { text: 'private message' });
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  await dispatcher.waitForCommand('session.send');
  coordinators.rename(id, 'Original');
  const task = (title: string) =>
    expect(
      coordinators.callTool({ coordinatorId: id, sessionId: router }, 'create_task', {
        title,
        content: 'private brief',
      }).ok,
    ).toBe(true);
  const url = path + '/work-report';
  const rewrite = () => api.post(url + '/rewrite', {});
  const read = async () => (await api.get(url)).body;
  const save = (subject: string, text: string | null, hidden = false, allowed = false) =>
    api.put(url + '/labels', { labels: [{ subject, text, hidden, allowed }] });
  let starts = 0,
    sends = 0;
  const begin = async () => {
    expect(await rewrite()).toMatchObject({ status: 200, body: { rewrite: { state: 'running' } } });
    const sid = (await dispatcher.waitForCommand('session.start', ++starts)).payload.sessionId;
    await started(dispatcher, sid);
    return async (reply: string) => {
      const input = (await dispatcher.waitForCommand('session.send', ++sends)).payload;
      expect(input.sessionId).toBe(sid);
      for (const event of claude.turn({ inputs: [input.inputId!], reply })) {
        const sent = dispatcher.emit(
          event.name === 'session.message' ? 'event.session.message.assistant' : 'event.' + event.name,
          { sessionId: sid, name: event.name, payload: event.payload } as never,
        );
        await dispatcher.waitForAck(sid, sent.seq);
      }
      return input.text;
    };
  };
  return { begin, read, rewrite, save, task, coordinators, id, server };
}
it('reserves one session, asks only twice for gaps and keeps accepted lines', async () => {
  const { begin, read, rewrite, task } = await setup();
  for (const title of ['one', 'two', 'three']) task(title);
  const reply = await begin();
  expect((await rewrite()).status).toBe(409);
  expect(await reply('C? public')).not.toContain('private');
  for (let i = 0; i < 2; i++) {
    const text = await reply('C overwrite');
    expect(text).not.toContain('Original');
    expect(text).toContain('T1 one\nT2 two\nT3 three');
  }
  expect(await read()).toMatchObject({
    rewrite: { state: 'partial', asked: 2 },
    labels: [{ text: 'public', check: true }],
  });
});
it('settles a lost reservation on restart and stops overdue sessions', async () => {
  const { server, id, begin, read } = await setup();
  server.runtime.db.$client
    .prepare("INSERT INTO coordinator_report_rewrites VALUES (?, 'lost', 'running', 0, NULL, ?)")
    .run(id, server.clock.now().toISOString());
  server.runtime.reportRewriter.tick(true);
  expect((await read()).rewrite.state).toBe('failed');
  const lateReply = await begin();
  server.clock.advance(300001);
  server.runtime.reportRewriter.tick();
  await lateReply('C late');
  expect((await read()).labels).toEqual([]);
  expect((await read()).rewrite).toMatchObject({ state: 'failed', error: expect.stringContaining('5 分钟') });
});

it('fails on no accepted lines', async () => {
  const { begin, read } = await setup();
  const reply = await begin();
  for (let i = 0; i < 3; i++) await reply('unrelated');
  expect(await read()).toMatchObject({ rewrite: { state: 'failed', error: expect.any(String) }, labels: [] });
});
it('only sends new or renamed titles, protecting concurrent edits and hiding', async () => {
  const { begin, read, task, save, coordinators, id, server } = await setup();
  task('first');
  const reply = await begin();
  await save('coordinator', 'Manual');
  await reply('C auto\nT1 public');
  expect(await read()).toMatchObject({
    rewrite: null,
    labels: expect.arrayContaining([expect.objectContaining({ text: 'Manual', by: 'user' })]),
  });
  await save('task:1', null, true);
  task('second');
  const text = await (await begin())('T2 ok');
  expect(text).toContain('T2 second');
  expect(text).not.toMatch(/Original|T1 first/);
  expect((await read()).labels).toContainEqual(expect.objectContaining({ subject: 'task:1', hidden: true }));
  await save('task:2', 'ok', false, true);
  expect((await save('task:2', 'different', false, true)).body.labels).toContainEqual(
    expect.objectContaining({ text: 'different', allowed: false }),
  );
  coordinators.rename(id, 'New name');
  server.runtime.db.$client.prepare('UPDATE crd_tasks SET title=? WHERE coordinator_id=? AND n=2').run('changed', id);
  expect((await read()).labels).toHaveLength(1);
  expect(await (await begin())('C new\nT2 new')).toContain('C New name\nT2 changed');
  expect((await read()).rewrite).toBeNull();
});
