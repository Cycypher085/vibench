import { it, expect } from 'vitest';
import {
  settings,
  choose,
  scopeKey,
  canWrite,
  save,
  read,
  clearConsole,
  reconcileDraft,
} from '../src/features/companion/state.ts';
it('drafts are bound to host, destination, topic and intent', () => {
  const key = scopeKey('host', 'assistant', 'topic', 'message');
  expect(
    new Set([
      key,
      scopeKey('other', 'assistant', 'topic', 'message'),
      scopeKey('host', 'codex', 'topic', 'message'),
      scopeKey('host', 'assistant', 'new', 'message'),
      scopeKey('host', 'assistant', 'topic', 'note'),
    ]).size,
  ).toBe(5);
});
it('theme input is data only and the first view honours an explicit waiting link', () => {
  expect(settings('{"colour":"url(x)","html":"alert(1)","density":99}')).toEqual(settings(''));
  expect(settings('').density).toBe('compact');
  const saved = { ...settings(''), density: 'airy' };
  expect(settings(JSON.stringify(saved))).toEqual(saved);
  expect(choose('?question=q', 'codex')).toBe('assistant');
  expect(choose('', 'codex')).toBe('codex');
  expect(choose('', null)).toBe('assistant');
});
it('stale, errored and ambiguous views cannot write', () => {
  expect(canWrite(100, 200, false, false)).toBe(true);
  expect(canWrite(100, 40000, false, false) || canWrite(100, 200, true, false) || canWrite(100, 200, false, true)).toBe(
    false,
  );
});
it('forgetting the pairing drops notes, drafts and pending receipts, leaving appearance alone', () => {
  const keys = ['console.v1/a/notes', 'console.v1/b/codex/pending', scopeKey('a', 'assistant', 't', 'message')];
  for (const key of keys) save(key, 'only this host');
  save('console.style', 'jade', true);
  clearConsole();
  for (const key of keys) expect(read(key)).toBe('');
  expect(read('console.style', true)).toBe('jade');
  save('console.style', '', true);
});
it('reconciles only a confirmed run in its own composer and never erases a later edit', () => {
  const rows = [{ id: 'id1', title: 'same', task: true }];
  save('chat', 'same');
  save('task', 'same');
  expect(reconcileDraft('unconfirmed', rows, 'chat', 'task')).toBeUndefined();
  expect(read('task')).toBe('same');
  expect(reconcileDraft('id1', rows, 'chat', 'task')).toEqual({ task: true, unchanged: true });
  expect(read('chat')).toBe('same');
  expect(read('task')).toBe('');
  save('task', 'newer');
  expect(reconcileDraft('id1', rows, 'chat', 'task')?.unchanged).toBe(false);
  expect(read('task')).toBe('newer');
  save('chat', '');
  save('task', '');
});
import {consoleSettled} from '../src/features/companion/state.ts';
it('blocks automatic shell replacement on unsent work or missing receipt',()=>{
  clearConsole();
  for(const name of ['pending','outbox','message','answer.abc','task','note']){
    const k=scopeKey('h','assistant','g',name);
    save(k,'x');expect(consoleSettled()).toBe(false);
    save(k,name==='outbox'?'[]':'');expect(consoleSettled()).toBe(true);
  }
  save(scopeKey('h','assistant','g','scroll'),'85');
  expect(consoleSettled()).toBe(true);
  clearConsole();
});
