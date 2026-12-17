import fc from 'fast-check';
import { sql } from 'drizzle-orm';
import { insertTaskNote } from '../src/store.ts';
import { crdTaskNotes } from '../src/schema.ts';
import { expect, it } from '@vibench/test-kit';
import { seam } from './support/world.ts';
import { currentSession } from '../src/workers/sessions.ts';

async function setup() {
  const w = await seam();
  const id = w.create();
  w.say(id, 'start');
  await w.settle();
  const router = (name: string, args: unknown) => w.call(id, name, args);
  expect(router('create_task', { title: 'Task', content: 'scope' }).ok).toBe(true);
  expect(router('open_worker', { name: 'checker', role: 'verify', message: 'stand by' }).ok).toBe(true);
  const sid = currentSession(w.db, id, 'checker')!.sessionId;
  const worker = (name: string, args: unknown) => w.call(id, name, args, sid);
  const assign = () =>
    expect(router('message_worker', { name: 'checker', task: 'T1', message: 'check' }).ok).toBe(true);
  const progress = (note: string) => worker('add_task_note', { task: 'T1', note });
  const set = (fields: object) => router('set_task_status', { id: 'T1', ...fields });
  const read = (who: typeof router, args: object = {}) => {
    const r = who('read', { id: 'T1', ...args });
    if (!r.ok) throw new Error(r.reason);
    return r.text;
  };
  return { w, id, sid, worker, router, assign, progress, set, read };
}

it('records only assigned progress silently, across validation and session boundaries', async () => {
  const { w, id, sid, router, assign, progress, set, read, worker } = await setup();
  const quiet = (fn: () => void) => {
    const thread = w.thread(id),
      batches = w.batches(id),
      sends = w.runner.of('send').length;
    fn();
    expect(w.thread(id)).toEqual(thread);
    expect(w.batches(id)).toEqual(batches);
    expect(w.runner.of('send')).toHaveLength(sends);
  };
  quiet(() => expect(progress('todo')).toMatchObject({ok:false,reason:expect.stringMatching(/choose.*doing or submitted/i)}));
  expect(set({ status: 'submitted' }).ok).toBe(true);
  quiet(() => expect(progress('unassigned')).toMatchObject({ok:false,reason:expect.stringMatching(/ask the router to assign/i)}));
  assign();
  await w.settle();
  await w.started(id, { sessionId: sid });
  await w.started(id);
  await w.turn(id, {reply: 'Worker is checking'});
  const batchesBefore = w.batches(id);
  const text = ' ' + '😀'.repeat(198) + ' ';
  quiet(() => {
    expect(progress(' \n ').ok).toBe(false);
    expect(progress('😀'.repeat(201)).ok).toBe(false);
    expect(progress(text).ok).toBe(true);
  });
  await w.settle();
  expect(w.batches(id)).toEqual(batchesBefore);
  expect(read(worker)).toContain(text);
  await w.turn(id, { sessionId: sid, reply: 'checked' });
  expect(w.thread(id).findLast((e) => e.kind === 'worker.turn_end')!.content.tasks).toEqual([]);
  expect(set({ status: 'done', approval_entry: 'E:1' }).ok).toBe(true);
  quiet(() => expect(progress('done').ok).toBe(false));
  expect(set({ note: 'router follow-up' })).toMatchObject({
    ok: false,
    reason: expect.stringContaining('create a new Task depending on it'),
  });
  expect(read(router)).not.toContain('router follow-up');
  expect(router('archive_worker', { name: 'checker' }).ok).toBe(true);
  quiet(() => expect(progress('archived').ok).toBe(false));
});

it('appends both authors in sequence and projects the same progress for both MCP readers', async () => {
  const { w, id, assign, progress, set, router, worker, read } = await setup();
  assign();
  for (let i = 1; i <= 12; i++) {
    const note = 'progress-' + String(i).padStart(2, '0');
    expect((i % 2 ? set({ note }) : progress(note)).ok).toBe(true);
  }
  expect(w.coordinators.tasksWithNotes(id)[0]!.notes.map(n => [n.by, n.text])).toEqual(
    Array.from({ length: 12 }, (_, i) => [i % 2 ? 'checker' : null, 'progress-' + String(i + 1).padStart(2, '0')]),
  );
  for (const who of [router, worker]) {
    const recent = read(who);
    expect(recent).not.toContain('progress-02');
    expect(recent).toMatch(/2 (earlier|older)/i);
    const full = read(who, { notes: 'all' });
    expect(full.match(/progress-\d\d/g)).toEqual(
      Array.from({ length: 12 }, (_, i) => 'progress-' + String(12 - i).padStart(2, '0')),
    );
    for (const [tool, args] of [
      ['read_status', {}],
      ['list', { what: 'tasks' }],
    ] as const) {
      const result = who(tool, args);
      expect(result).toMatchObject({ ok: true, text: expect.stringContaining('progress-12') });
      if (!result.ok) throw new Error(result.reason);
      const taskLine = result.text.split('\n').find(line => line.startsWith('T1 '));
      expect(taskLine).toContain('progress-12');
      expect(taskLine).not.toContain('progress-11');
    }
  }
  expect(set({ status: 'submitted', note: '😀'.repeat(201) }).ok).toBe(false);
  expect(set({ status: 'done', note: 'bad approval', approval_entry: 'E:999' }).ok).toBe(false);
  expect(set({ note: null }).ok).toBe(false);
  expect(w.coordinators.tasks(id)[0]!.status).toBe('doing');
  expect(read(worker, { notes: 'all' })).not.toContain('bad approval');
  expect(w.thread(id).filter((e) => e.content.tool === 'set_task_status' && e.rejected)).toHaveLength(3);
  w.db.run(sql.raw("CREATE TEMP TRIGGER fail_update BEFORE UPDATE ON crd_tasks BEGIN SELECT RAISE(ABORT, 'test'); END"));
  expect(set({ status:'submitted', note:'rollback progress' }).ok).toBe(false);
  expect(read(worker,{notes:'all'})).not.toContain('rollback progress');
  w.db.run(sql.raw('DROP TRIGGER fail_update'));
  expect(router('drop_task', { id: 'T1' }).ok).toBe(true);
  expect(progress('dropped').ok).toBe(false);
});

it('preserves historical text and checks both authors by Unicode code points', async () => {
  const {w,id,assign,progress,set,worker,router,read} = await setup();
  assign();
  const legacy = '\t' + '旧💭'.repeat(4000) + '\n';
  insertTaskNote(w.db,id,1,null,legacy,'older');
  for(const who of [worker,router]) expect(read(who)).toContain('Router · older\n' + legacy);
  const piece = fc.constantFrom('😀','e\u0301','\u200b','\n',' ','字');
  fc.assert(fc.property(fc.array(piece,{minLength:1,maxLength:12}),fc.integer({min:1,max:200}), (parts,n) => {
    const note=parts.join('').repeat(n);
    const legal=note.trim().length>0 && Array.from(note).length<=200;
    expect(set({note}).ok).toBe(legal);
    expect(progress(note).ok).toBe(legal);
    if(legal){
      const rows=w.db.select().from(crdTaskNotes).orderBy(crdTaskNotes.n).all().slice(-2);
      expect(rows.map(r=>[r.author,r.text])).toEqual([[null,note],['checker',note]]);
    }
  }),{seed:292,numRuns:35});
});
