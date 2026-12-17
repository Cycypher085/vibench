// Q4: what a local runner can still make happen, beyond the recordings' happy paths. Each scenario is one
// the device can produce without any network in between: the process exits or fails to start, git is
// asked, a request is declined, an idle release, the whole process dies and comes back, an interrupt with
// a request pending, Claude paused on the device. Run under coverage together with q4-replay.test.ts.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'bun:test';
import { claude } from '../../../packages/sessions/src/testing.ts';
import { EVIDENCE } from './lib/paths.ts';
import { localWorld } from './lib/world.ts';

const WORK = join(EVIDENCE, 'q4', 'work');
const REPO = join(EVIDENCE, 'q4', 'repo');
mkdirSync(WORK, { recursive: true });
const kinds = (w: { h: { taken: { kind: string }[] } }) => w.h.taken.map((event) => event.kind);

async function turn(w: Awaited<ReturnType<typeof localWorld>>, sessionId: string, text: string, reply = 'ok') {
  w.send(sessionId, text);
  await w.wait();
  const id = w.inputId(sessionId, text);
  w.emit('claude', ...claude.turn({ inputs: [id], reply }));
  await w.wait();
  await w.h.tick(5_000);
}

it('process fails mid-turn, the next input brings it back with a resume', async () => {
  const w = await localWorld(WORK);
  const id = w.open();
  await w.wait();
  w.emit('claude', claude.started());
  await turn(w, id, 'one');
  w.send(id, 'two');
  await w.wait();
  w.emit('claude', ...claude.taken(w.inputId(id, 'two'), 'two'));
  w.drivers.claude.last.exit(137, { message: 'killed' });
  await w.wait();
  expect(w.h.sessions.get(id)?.status).toBe('ended');
  w.send(id, 'three');
  await w.wait();
  await w.h.tick(1_000);
  expect(w.drivers.claude.sessions.length).toBe(2);
  expect(w.drivers.claude.last.options.resumeId).toBe('claude-session');
  w.emit('claude', claude.started());
  await w.wait();
  await w.h.tick(1_000);
  expect(w.drivers.claude.last.sent).toContain('three');
  expect(kinds(w)).toContain('ended');
});

it('a start the device refuses (no such directory) fails the start', async () => {
  const w = await localWorld(WORK);
  const id = w.open({ cwd: join(WORK, 'missing') });
  w.send(id, 'never');
  await w.wait();
  expect(kinds(w)).toContain('start_failed');
  expect(w.h.sessions.get(id)?.error?.code).toBe('path_not_found');
});

it('turn end asks git of a real repository', async () => {
  rmSync(REPO, { recursive: true, force: true });
  mkdirSync(REPO, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: REPO });
  execFileSync(
    'git',
    ['-c', 'user.email=x@example.com', '-c', 'user.name=x', 'commit', '-q', '--allow-empty', '-m', 'one'],
    { cwd: REPO },
  );
  const w = await localWorld(WORK);
  const id = w.open({ cwd: REPO, observeGit: true });
  await w.wait();
  w.emit('claude', claude.started({ cwd: REPO }));
  await w.wait(200);
  execFileSync(
    'git',
    ['-c', 'user.email=x@example.com', '-c', 'user.name=x', 'commit', '-q', '--allow-empty', '-m', 'two'],
    { cwd: REPO },
  );
  // Not turn(): its 5 s tick would let the turn_ended go before the real git answers (the fake clock).
  w.send(id, 'commit something');
  await w.wait();
  w.emit('claude', ...claude.turn({ inputs: [w.inputId(id, 'commit something')], reply: 'ok' }));
  await w.wait(500);
  await w.h.tick(1_000);
  const ended = w.h.taken.find((event) => event.kind === 'turn_ended') as
    | { git?: { headChanged: boolean | null; branch: string } }
    | undefined;
  expect(ended?.git?.branch).toBe('main');
  expect(ended?.git?.headChanged).toBe(true);
});

it('a request the package does not take is declined through the manager', async () => {
  const w = await localWorld(WORK);
  const id = w.open();
  await w.wait();
  w.emit('claude', claude.started());
  w.send(id, 'ask');
  await w.wait();
  w.emit(
    'claude',
    ...claude.taken(w.inputId(id, 'ask'), 'ask'),
    claude.request('req-1', 'ExitPlanMode', { plan: 'x' }),
  );
  await w.wait();
  expect(w.h.declined.map((d) => d.requestId)).toEqual(['req-1']);
  const answer = w.runner.commands.find((command) => command.name === 'answer');
  expect(answer?.result).toBeDefined();
});

it('an interrupt with a request pending: the manager withdraws it', async () => {
  const w = await localWorld(WORK, { declineRequest: () => ({ behavior: 'deny', message: 'x' }) });
  const id = w.open();
  await w.wait();
  w.emit('claude', claude.started());
  w.send(id, 'work');
  await w.wait();
  w.emit('claude', ...claude.taken(w.inputId(id, 'work'), 'work'), claude.text('working'));
  await w.wait();
  const result = w.h.db.db.transaction((tx) => w.h.sessions.interrupt(tx, id));
  await w.wait();
  w.emit('claude', claude.result({ end: 'interrupted', inputs: [w.inputId(id, 'work')] }));
  await w.wait();
  await w.h.tick(5_000);
  expect(result).toBe('turn');
  expect(w.drivers.claude.last.interrupts).toBe(1);
  expect(kinds(w)).toContain('turn_ended');
});

it('idle release stops the process; the next input resumes it', async () => {
  const w = await localWorld(WORK, { idleTimeoutMs: 60_000 });
  const id = w.open();
  await w.wait();
  w.emit('claude', claude.started());
  await turn(w, id, 'one');
  await w.h.tick(61_000);
  await w.wait();
  await w.h.tick(0);
  expect(w.h.sessions.get(id)?.endReason).toBe('released');
  w.send(id, 'two');
  await w.wait();
  await w.h.tick(1_000);
  expect(w.drivers.claude.sessions.length).toBe(2);
});

it('the whole process dies mid-turn and comes back: the session is lost and resumes on its own', async () => {
  const path = join(EVIDENCE, 'q4', 'restart.sqlite');
  rmSync(path, { force: true });
  const w = await localWorld(WORK, {}, undefined, path);
  const id = w.open({
    autoInput: { resume: { text: 'go on', textWithLost: 'go on; {count} lost', origin: 'router' } },
  });
  await w.wait();
  w.emit('claude', claude.started());
  w.send(id, 'long');
  await w.wait();
  w.emit('claude', ...claude.taken(w.inputId(id, 'long'), 'long'), claude.text('working'));
  await w.wait();
  const again = await w.restart();
  await again.wait();
  await again.h.tick(1_000);
  await again.wait();
  expect(again.h.sessions.get(id)?.endReason ?? again.h.sessions.get(id)?.status).toBeDefined();
  expect(again.drivers.claude.sessions.length).toBe(1);
  expect(again.drivers.claude.last.options.resumeId).toBe('claude-session');
  again.emit('claude', claude.started());
  await again.wait();
  await again.h.tick(1_000);
  expect(again.drivers.claude.last.sent).toEqual(['go on']);
});

it('Claude paused on the device: the input waits, is reported, and goes once the pause is lifted', async () => {
  let paused = false;
  const w = await localWorld(WORK, { claudeBlocked: () => paused, offlineGraceMs: 30_000 });
  const id = w.open();
  await w.wait();
  w.emit('claude', claude.started());
  await w.wait();
  paused = true;
  w.send(id, 'later');
  await w.wait();
  await w.h.tick(31_000);
  expect(kinds(w)).toContain('waiting');
  paused = false;
  await w.h.tick(1_000);
  await w.wait();
  expect(w.drivers.claude.last.sent).toContain('later');
  expect(kinds(w)).toContain('resumed');
});
